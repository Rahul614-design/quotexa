"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { createAdminClient } from "@/server/db/admin";
import { fromDbError, UserFacingError } from "@/server/errors";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { logActivity } from "@/server/services/activity";
import { hashToken } from "@/server/services/invitations";
import { lookupPortalToken } from "@/server/services/portal";
import { formToObject, runAction } from "./run";

const schema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/),
  action: z.enum(["accepted", "rejected", "comment", "change_request"]),
  message: z.string().trim().max(4000).optional().transform((v) => v || null),
  signer: z.string().trim().max(120).optional().transform((v) => v || null),
});

async function respond(token: string, action: string, message: string | null, signer: string | null) {
  const ip = await clientIp();
  const ua = (await headers()).get("user-agent")?.slice(0, 500) ?? null;
  const { data, error } = await createAdminClient().rpc("portal_respond", {
    p_token_hash: hashToken(token),
    p_action: action,
    p_message: message,
    p_signer: signer,
    p_ip: /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null,
    p_user_agent: ua,
  });
  if (error) throw fromDbError(error, "We couldn't record your response.");
  return data as string;
}

/** Customer actions on the public quotation page. No account needed; the link is the key. */
export async function portalAction(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(schema, formToObject(formData), async ({ token, action, message, signer }) => {
    await rateLimit("portal:ip", await clientIp(), 30, 600);
    await rateLimit("portal:token", hashToken(token).slice(0, 32), 20, 600);
    const t = await lookupPortalToken(token);
    if (!t) throw new UserFacingError("This link is no longer valid. Please ask for a new one.", "not_found");
    if (action === "rejected" && !message) throw new UserFacingError("Please tell us why, so we can improve our offer.");
    await respond(token, action, message, signer);
    await logActivity({ organizationId: t.organization_id, actorId: null, actorType: "customer", entityType: "quotation", entityId: t.quotation_id, action, metadata: { via: "portal", ...(message ? { reason: message.slice(0, 500) } : {}), ...(signer ? { signer } : {}) } });
    revalidatePath(`/q/${token}`);
    const messages: Record<string, string> = {
      accepted: "Thank you! Your acceptance has been recorded and the team has been told.",
      rejected: "Thank you for letting us know. The team has been told.",
      comment: "Your message has been sent.",
      change_request: "Your change request has been sent. You'll get an updated quotation.",
    };
    return { ok: true, data: undefined, message: messages[action] };
  });
}

/** Called from the page after it loads in a browser, so link previews don't count as views. */
export async function portalRecordView(token: string): Promise<void> {
  try {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return;
    await rateLimit("portal-view:ip", await clientIp(), 60, 600);
    const t = await lookupPortalToken(token);
    if (!t) return;
    const { data: before } = await createAdminClient().from("quotations").select("status").eq("organization_id", t.organization_id).eq("id", t.quotation_id).single();
    await respond(token, "viewed", null, null);
    if (before?.status === "sent") await logActivity({ organizationId: t.organization_id, actorId: null, actorType: "customer", entityType: "quotation", entityId: t.quotation_id, action: "viewed", metadata: { via: "portal" } });
  } catch (err) {
    console.error("[portal-view]", err);
  }
}
