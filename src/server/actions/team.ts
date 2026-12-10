"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/lib/action-result";
import { ORG_ROLES, type OrgRole } from "@/lib/permissions";
import { inviteSchema } from "@/lib/validation/organization";
import { createClient } from "@/server/db/server";
import { ACTIVE_ORG_COOKIE, authorize, getUser } from "@/server/auth/session";
import { fromDbError, UserFacingError } from "@/server/errors";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { logActivity } from "@/server/services/activity";
import { createInvitation, resendInvitation as resendInvitationService } from "@/server/services/invitations";
import { formToObject, runAction } from "./run";

/** When the email could not be sent, `shareUrl` carries the link for the inviter to share. */
export type InviteResult = { shareUrl: string | null };
export type InviteFormState = FormState<InviteResult>;

const linkMessage = (email: string) =>
  `The invitation for ${email} is saved, but the email could not be sent. Copy the link below and send it to them (for example on WhatsApp). It works for 7 days.`;

export async function inviteMember(_prev: InviteFormState, formData: FormData): Promise<InviteFormState> {
  return runAction<typeof inviteSchema, InviteResult>(inviteSchema, formToObject(formData), async (input) => {
    const { user, membership } = await authorize("team.invite");
    await rateLimit("invite:user", user.id, 50, 86400);
    const { url, emailed } = await createInvitation(
      { userId: user.id, fullName: user.fullName, organizationId: membership.organizationId, organizationName: membership.organizationName, role: membership.role },
      input.email,
      input.role as OrgRole,
    );
    revalidatePath("/settings/team");
    return emailed
      ? { ok: true as const, data: { shareUrl: null }, message: `Invitation sent to ${input.email}.` }
      : { ok: true as const, data: { shareUrl: url }, message: linkMessage(input.email) };
  });
}

const idSchema = z.object({ id: z.uuid() });

export async function revokeInvitation(_prev: FormState, formData: FormData) {
  return runAction(idSchema, formToObject(formData), async ({ id }) => {
    const { user, membership } = await authorize("team.invite");
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("invitations")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id)
      .eq("organization_id", membership.organizationId)
      .is("accepted_at", null)
      .select("id, email")
      .maybeSingle();
    if (error) throw fromDbError(error);
    if (!data) throw new UserFacingError("That invitation is no longer open.", "not_found");
    await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "invitation", entityId: id, action: "revoked", metadata: { email: data.email } });
    revalidatePath("/settings/team");
    return { ok: true as const, data: undefined, message: "Invitation revoked." };
  });
}

export async function resendInvitation(_prev: InviteFormState, formData: FormData): Promise<InviteFormState> {
  return runAction<typeof idSchema, InviteResult>(idSchema, formToObject(formData), async ({ id }) => {
    const { user, membership } = await authorize("team.invite");
    await rateLimit("invite:user", user.id, 50, 86400);
    const { url, emailed } = await resendInvitationService(
      { userId: user.id, fullName: user.fullName, organizationId: membership.organizationId, organizationName: membership.organizationName, role: membership.role },
      id,
    );
    revalidatePath("/settings/team");
    return emailed
      ? { ok: true as const, data: { shareUrl: null }, message: "A new invitation link has been sent." }
      : { ok: true as const, data: { shareUrl: url }, message: "A new link was created, but the email could not be sent. Copy it and share it yourself. The old link no longer works." };
  });
}

export async function changeMemberRole(_prev: FormState, formData: FormData) {
  const schema = z.object({ memberId: z.uuid(), role: z.enum(ORG_ROLES) });
  return runAction(schema, formToObject(formData), async (input) => {
    const { user, membership } = await authorize("team.manage");
    const supabase = await createClient();
    // The database function re-checks every rule (owner/admin limits, self-changes).
    const { error } = await supabase.rpc("change_member_role", { p_member_id: input.memberId, p_role: input.role });
    if (error) throw fromDbError(error);
    await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "member", entityId: input.memberId, action: "role_changed", metadata: { role: input.role } });
    revalidatePath("/settings/team");
    return { ok: true as const, data: undefined, message: "Role updated." };
  });
}

export async function setMemberStatus(_prev: FormState, formData: FormData) {
  const schema = z.object({ memberId: z.uuid(), status: z.enum(["active", "disabled"]) });
  return runAction(schema, formToObject(formData), async (input) => {
    const { user, membership } = await authorize("team.manage");
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_member_status", { p_member_id: input.memberId, p_status: input.status });
    if (error) throw fromDbError(error);
    await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "member", entityId: input.memberId, action: input.status === "active" ? "enabled" : "disabled" });
    revalidatePath("/settings/team");
    return { ok: true as const, data: undefined, message: input.status === "active" ? "Access restored." : "Access removed." };
  });
}

export async function acceptInvitation(_prev: FormState, formData: FormData) {
  const schema = z.object({ token: z.string().min(32).max(128) });
  return runAction(schema, formToObject(formData), async ({ token }) => {
    const user = await getUser();
    if (!user) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);
    await rateLimit("invite:accept", await clientIp(), 20, 3600);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("accept_invitation", { p_token: token });
    if (error) throw fromDbError(error, "We couldn't accept this invitation.");
    const organizationId = data as string;
    (await cookies()).set(ACTIVE_ORG_COOKIE, organizationId, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365,
    });
    await logActivity({ organizationId, actorId: user.id, entityType: "member", action: "joined" });
    revalidatePath("/", "layout");
    redirect("/dashboard?joined=1");
  });
}
