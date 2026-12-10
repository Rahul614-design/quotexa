import type { Metadata } from "next";
import { Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InviteForm } from "@/features/team/invite-form";
import { InvitationActions, RoleSelect, StatusToggle } from "@/features/team/member-actions";
import { ROLE_LABELS, assignableRoles, canManageMember, type OrgRole } from "@/lib/permissions";
import { initials } from "@/lib/utils";
import { requirePagePermission } from "@/server/auth/session";
import { createClient } from "@/server/db/server";

export const metadata: Metadata = { title: "Team" };

type MemberRow = { id: string; user_id: string; role: OrgRole; status: "active" | "disabled"; joined_at: string; profile: { full_name: string; email: string | null } | null };

export default async function TeamPage() {
  const { user, membership } = await requirePagePermission("team.view");
  const supabase = await createClient();
  const org = membership.organizationId;

  const [{ data: members, error }, { data: invites }, { data: limit }] = await Promise.all([
    supabase.from("organization_members").select("id, user_id, role, status, joined_at, profile:profiles!organization_members_user_id_profiles_fkey(full_name, email)").eq("organization_id", org).order("joined_at"),
    supabase.from("invitations").select("id, email, role, expires_at, created_at").eq("organization_id", org).is("accepted_at", null).is("revoked_at", null).order("created_at", { ascending: false }),
    supabase.rpc("org_plan_limit", { p_org: org, p_key: "max_users" }),
  ]);
  if (error) throw new Error(`Could not load team: ${error.message}`);

  const rows = (members ?? []) as unknown as MemberRow[];
  const activeCount = rows.filter((m) => m.status === "active").length;
  const openInvites = (invites ?? []).filter((i) => new Date(i.expires_at) > new Date());
  const expiredInvites = (invites ?? []).filter((i) => new Date(i.expires_at) <= new Date());
  const assignable = assignableRoles(membership.role);
  const seatsUsed = activeCount + openInvites.length;

  return (
    <>
      <PageHeader
        title="Team"
        description={typeof limit === "number" ? `${seatsUsed} of ${limit} seats used on your plan (members and pending invitations).` : `${activeCount} active members.`}
      />

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Invite a teammate</CardTitle>
          <CardDescription>They’ll get an email with a link that expires in 7 days.</CardDescription>
        </CardHeader>
        <CardContent><InviteForm assignable={assignable} /></CardContent>
      </Card>

      <Card className="mb-6">
        <CardHeader><CardTitle>Members</CardTitle></CardHeader>
        <ul className="divide-y divide-line">
          {rows.map((m) => {
            const name = m.profile?.full_name || m.profile?.email || "Member";
            const isSelf = m.user_id === user.id;
            const manageable = !isSelf && canManageMember(membership.role, m.role);
            return (
              <li key={m.id} className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700">{initials(name)}</span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">
                      {name} {isSelf && <span className="font-normal text-ink-subtle">(you)</span>}
                    </p>
                    <p className="truncate text-xs text-ink-muted">{m.profile?.email}</p>
                  </div>
                  {m.status === "disabled" && <Badge tone="danger">No access</Badge>}
                </div>
                {manageable ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {m.status === "active" && <RoleSelect memberId={m.id} role={m.role} assignable={assignable} />}
                    <StatusToggle memberId={m.id} status={m.status} />
                  </div>
                ) : (
                  <Badge tone={m.role === "owner" ? "info" : "neutral"}>{ROLE_LABELS[m.role]}</Badge>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card>
        <CardHeader><CardTitle>Pending invitations</CardTitle></CardHeader>
        {openInvites.length + expiredInvites.length === 0 ? (
          <CardContent><EmptyState icon={Users} title="No pending invitations" description="Invitations you send appear here until they're accepted." /></CardContent>
        ) : (
          <ul className="divide-y divide-line">
            {[...openInvites, ...expiredInvites].map((i) => {
              const expired = new Date(i.expires_at) <= new Date();
              // Keyed by email (one pending invite per email): Resend replaces the
              // row with a new id, and the new link must stay on screen.
              return (
                <li key={i.email} className="flex flex-col gap-2 px-6 py-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{i.email}</p>
                    <p className="text-xs text-ink-muted">
                      {ROLE_LABELS[i.role as OrgRole]} · {expired ? "Expired" : `Expires ${new Date(i.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`}
                    </p>
                  </div>
                  {expired && <Badge tone="warning">Expired</Badge>}
                  {assignable.includes(i.role as OrgRole) && <InvitationActions id={i.id} />}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
