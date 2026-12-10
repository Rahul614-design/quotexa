import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { OrgStatusControl, SubscriptionForm } from "@/features/admin/admin-forms";
import { activityLabel } from "@/lib/activity-labels";
import { formatDate, formatDateTime, localDate } from "@/lib/dates";
import { ROLE_LABELS, type OrgRole } from "@/lib/permissions";
import { requirePlatformAdmin } from "@/server/auth/platform-admin";
import { createAdminClient } from "@/server/db/admin";

export const metadata = { title: "Organization" };

export default async function AdminOrganization({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const admin = createAdminClient();
  const [{ data: o }, { data: sub }, { data: members }, { data: plans }, { data: usage }, { count: quotes }, { data: activity }] = await Promise.all([
    admin.from("organizations").select("*").eq("id", id).maybeSingle(),
    admin.from("organization_subscriptions").select("*").eq("organization_id", id).maybeSingle(),
    admin.from("organization_members").select("user_id, role, status, created_at, profile:profiles!organization_members_user_id_profiles_fkey(full_name, email)").eq("organization_id", id).order("created_at"),
    admin.from("subscription_plans").select("id, name").order("sort_order"),
    admin.rpc("org_usage", { p_org: id }),
    admin.from("quotations").select("id", { count: "exact", head: true }).eq("organization_id", id).is("deleted_at", null),
    admin.from("activity_logs").select("id, entity_type, action, actor_type, created_at").eq("organization_id", id).order("created_at", { ascending: false }).limit(15),
  ]);
  if (!o) notFound();
  const u = (usage ?? {}) as Record<string, number>;
  const ymd = (v: string | null) => (v ? localDate(new Date(v)) : "");
  return (
    <>
      <PageHeader title={o.name} description={[o.legal_name, o.city, o.gstin].filter(Boolean).join(" · ")} actions={<OrgStatusControl organizationId={o.id} status={o.status} />} />
      {o.status === "suspended" && <Alert tone="error" className="mb-6">Suspended{o.suspended_reason ? `: ${o.suspended_reason}` : ""}</Alert>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Details</CardTitle></CardHeader>
          <CardContent className="grid gap-1.5 text-sm">
            <p><span className="text-ink-muted">Created:</span> {formatDateTime(o.created_at)}</p>
            <p><span className="text-ink-muted">Setup:</span> {o.onboarding_completed_at ? `finished ${formatDate(o.onboarding_completed_at)}` : `step ${o.onboarding_step} of 7`}</p>
            <p><span className="text-ink-muted">Contact:</span> {[o.email, o.phone].filter(Boolean).join(" · ") || "—"}</p>
            <p><span className="text-ink-muted">Category:</span> {o.business_category ?? "—"}</p>
            <p><span className="text-ink-muted">Usage:</span> {u.users} users · {quotes ?? 0} quotations ({u.quotations_this_month} this month) · {u.products} products · {u.storage_mb} MB</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Subscription</CardTitle></CardHeader>
          <CardContent>
            {sub ? (
              <>
                {sub.razorpay_subscription_id && <p className="mb-3 text-xs text-ink-muted">Razorpay subscription {sub.razorpay_subscription_id}{sub.pending_plan_id ? " · upgrade awaiting payment" : ""}</p>}
                <SubscriptionForm organizationId={o.id} plans={plans ?? []} current={{ planId: sub.plan_id, status: sub.status, trialEndsAt: ymd(sub.trial_ends_at), periodEnd: ymd(sub.current_period_end) }} />
              </>
            ) : <p className="text-sm text-ink-muted">No subscription row.</p>}
          </CardContent>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader><CardTitle>Members</CardTitle></CardHeader>
        <Table>
          <THead><TR><TH>Name</TH><TH>Role</TH><TH>Status</TH><TH className="hidden md:table-cell">Joined</TH></TR></THead>
          <TBody>
            {(members ?? []).map((m) => {
              const p = m.profile as unknown as { full_name: string; email: string | null } | null;
              return <TR key={m.user_id}><TD><p className="font-medium">{p?.full_name || "—"}</p><p className="text-xs text-ink-muted">{p?.email}</p></TD><TD>{ROLE_LABELS[m.role as OrgRole]}</TD><TD><Badge tone={m.status === "active" ? "success" : "neutral"}>{m.status}</Badge></TD><TD className="hidden md:table-cell">{formatDate(m.created_at)}</TD></TR>;
            })}
          </TBody>
        </Table>
      </Card>
      <Card className="mt-6">
        <CardHeader><CardTitle>Recent activity</CardTitle></CardHeader>
        <CardContent className="grid gap-1 text-sm">
          {(activity ?? []).length === 0 ? <p className="text-ink-muted">Nothing yet.</p> : activity!.map((a) => <p key={a.id}><span className="text-ink-muted">{formatDateTime(a.created_at)}</span> · {activityLabel(a.entity_type, a.action)}{a.actor_type === "platform_admin" ? " (platform admin)" : ""}</p>)}
        </CardContent>
      </Card>
    </>
  );
}
