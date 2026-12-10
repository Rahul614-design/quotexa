"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { formatDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { authorize } from "@/server/auth/session";
import { createAdminClient } from "@/server/db/admin";
import { createClient } from "@/server/db/server";
import { fromDbError, UserFacingError } from "@/server/errors";
import { emailLayout, isEmailConfigured, sendEmail } from "@/server/integrations/email";
import { logActivity } from "@/server/services/activity";
import { createPortalLink, revokePortalLinks } from "@/server/services/portal";
import { loadEditableQuotation } from "@/server/services/quotations";
import { formToObject, runAction } from "./run";

export type ShareResult = ActionResult<{ url: string; emailed: boolean; emailNote: string | null; whatsappText: string; phone: string | null }>;

/**
 * Sends a quotation: marks it sent (the database refuses if approval is
 * still needed), creates the customer's link, and emails it when email is
 * set up and the customer has an address. Always returns the link so it can
 * also be shared on WhatsApp or copied.
 */
export async function shareQuotation(_prev: unknown, formData: FormData): Promise<ShareResult> {
  const schema = z.object({ id: z.uuid(), email: z.literal("on").optional() });
  return runAction(schema, formToObject(formData), async ({ id, email }) => {
    const ctx = await authorize("quotations.create");
    const org = ctx.membership.organizationId;
    const q0 = await loadEditableQuotation(id, ctx);
    if (!["draft", "approved", "sent", "viewed"].includes(q0.status)) throw new UserFacingError(`A ${q0.status} quotation can't be sent.`);
    const admin = createAdminClient();
    if (q0.status === "draft" || q0.status === "approved") {
      const { error } = await admin.rpc("transition_quotation", { p_org: org, p_id: id, p_actor: ctx.user.id, p_to: "sent", p_reason: null });
      if (error) throw fromDbError(error, "We couldn't send the quotation.");
    }
    const supabase = await createClient();
    const { data: q } = await supabase.from("quotations").select("number, title, valid_until, grand_total, customer:customers(name, email, phone)").eq("organization_id", org).eq("id", id).single();
    if (!q) throw new UserFacingError("Quotation not found.", "not_found");
    const c = q.customer as unknown as { name: string; email: string | null; phone: string | null } | null;
    const url = await createPortalLink(org, id, q.valid_until, ctx.user.id);

    let emailed = false;
    let emailNote: string | null = null;
    if (email) {
      if (!isEmailConfigured()) emailNote = "Email isn't set up yet, so nothing was emailed. Share the link instead.";
      else if (!c?.email) emailNote = "This customer has no email address. Share the link instead.";
      else {
        try {
          const { html, text } = emailLayout({
            heading: `Quotation ${q.number} from ${ctx.membership.organizationName}`,
            paragraphs: [`Dear ${c.name},`, `Please find our quotation "${q.title}" for ${formatINR(q.grand_total)}, valid until ${formatDate(q.valid_until)}.`, "You can view it, download the PDF, ask questions or accept it online."],
            cta: { label: "View quotation", url },
            footer: `Sent by ${ctx.user.fullName} at ${ctx.membership.organizationName} using Quotexa.`,
          });
          await sendEmail({ to: c.email, subject: `Quotation ${q.number} from ${ctx.membership.organizationName}`, html, text, replyTo: ctx.user.email });
          emailed = true;
        } catch (err) {
          console.error("[quotation-email-failed]", err);
          emailNote = "The email could not be sent. Share the link instead.";
        }
      }
    }
    await logActivity({ organizationId: org, actorId: ctx.user.id, entityType: "quotation", entityId: id, action: q0.status === "sent" || q0.status === "viewed" ? "link_created" : "sent", metadata: { number: q.number, emailed } });
    revalidatePath(`/quotations/${id}`);
    revalidatePath("/quotations");
    const whatsappText = `Dear ${c?.name ?? "Sir/Madam"}, please find our quotation ${q.number} (${formatINR(q.grand_total)}) here: ${url}`;
    const phone = c?.phone ? c.phone.replace(/[^0-9]/g, "").replace(/^0+/, "") : null;
    return { ok: true, data: { url, emailed, emailNote, whatsappText, phone: phone && phone.length === 10 ? `91${phone}` : phone } };
  });
}

export async function revokeQuotationLinks(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.uuid() }), formToObject(formData), async ({ id }) => {
    const ctx = await authorize("quotations.create");
    const q = await loadEditableQuotation(id, ctx);
    await revokePortalLinks(ctx.membership.organizationId, id);
    await logActivity({ organizationId: ctx.membership.organizationId, actorId: ctx.user.id, entityType: "quotation", entityId: id, action: "link_revoked", metadata: { number: q.number } });
    revalidatePath(`/quotations/${id}`);
    return { ok: true, data: undefined, message: "The customer link is turned off." };
  });
}
