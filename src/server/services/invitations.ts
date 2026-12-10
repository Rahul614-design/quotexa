import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { publicEnv } from "@/lib/env";
import { ROLE_LABELS, assignableRoles, type OrgRole } from "@/lib/permissions";
import { createClient } from "@/server/db/server";
import { emailLayout, sendEmail } from "@/server/integrations/email";
import { fromDbError, UserFacingError } from "@/server/errors";
import { logActivity } from "./activity";

export const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/** 32 random bytes, URL-safe. Only its hash is stored. */
export const newToken = () => randomBytes(32).toString("base64url");

type Inviter = { userId: string; fullName: string; organizationId: string; organizationName: string; role: OrgRole };

/**
 * Creates an invitation and emails the link. The database re-checks the
 * inviter's role and the plan's seat limit, so this cannot be bypassed.
 */
export async function createInvitation(inviter: Inviter, email: string, role: OrgRole) {
  if (!assignableRoles(inviter.role).includes(role)) {
    throw new UserFacingError(`You can't invite someone as ${ROLE_LABELS[role]}.`, "forbidden");
  }
  const supabase = await createClient();

  const token = newToken();
  const { data, error } = await supabase
    .from("invitations")
    .insert({
      organization_id: inviter.organizationId,
      email,
      role,
      token_hash: hashToken(token),
      invited_by: inviter.userId,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") throw new UserFacingError(`${email} already has a pending invitation.`, "conflict");
    throw fromDbError(error, "We couldn't create the invitation.");
  }

  const url = inviteUrl(token);
  let emailed = true;
  try {
    await sendInvitationEmail({ email, role, url, inviterName: inviter.fullName, organizationName: inviter.organizationName });
  } catch (err) {
    // The invitation is saved either way. If email isn't working, the inviter
    // gets the link to share themselves instead of a dead end.
    console.error("[invitation-email-failed]", err);
    emailed = false;
  }
  await logActivity({ organizationId: inviter.organizationId, actorId: inviter.userId, entityType: "invitation", entityId: data.id, action: "invited", metadata: { email, role, emailed } });
  return { id: data.id as string, url, emailed };
}

export const inviteUrl = (token: string) => `${publicEnv.siteUrl}/invite/${token}`;

export async function sendInvitationEmail(opts: { email: string; role: OrgRole; url: string; inviterName: string; organizationName: string }) {
  const { url } = opts;
  const { html, text } = emailLayout({
    heading: `Join ${opts.organizationName} on Quotexa`,
    paragraphs: [
      `${opts.inviterName || "A colleague"} has invited you to join ${opts.organizationName} as ${ROLE_LABELS[opts.role]}.`,
      "Quotexa is where your team creates quotations, tracks approvals and follows up with customers.",
      "This invitation expires in 7 days.",
    ],
    cta: { label: "Accept invitation", url },
    footer: "If you weren't expecting this invitation, you can ignore this email.",
  });
  await sendEmail({ to: opts.email, subject: `You're invited to ${opts.organizationName} on Quotexa`, html, text });
}

/** Revokes the old link and sends a fresh one with a new 7-day expiry. */
export async function resendInvitation(inviter: Inviter, invitationId: string) {
  const supabase = await createClient();
  const { data: inv, error } = await supabase
    .from("invitations")
    .select("id, email, role, organization_id, accepted_at, revoked_at")
    .eq("id", invitationId)
    .eq("organization_id", inviter.organizationId)
    .maybeSingle();
  if (error) throw fromDbError(error);
  if (!inv || inv.accepted_at || inv.revoked_at) throw new UserFacingError("That invitation is no longer open.", "not_found");

  const { error: revokeError } = await supabase.from("invitations").update({ revoked_at: new Date().toISOString() }).eq("id", inv.id);
  if (revokeError) throw fromDbError(revokeError);
  return createInvitation(inviter, inv.email, inv.role as OrgRole);
}
