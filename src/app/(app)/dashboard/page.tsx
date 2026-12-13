import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, CalendarClock, Info } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { QuotationStatusBadge } from "@/components/feedback/status-badge";
import { Timeline } from "@/components/feedback/timeline";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CountUp } from "@/components/motion/count-up";
import { MonthlyRevenueChart } from "@/features/dashboard/charts";
import { DateRangeFilter } from "@/features/dashboard/date-filter";
import { activityLabel } from "@/lib/activity-labels";
import { formatDate, formatDateTime, resolveRange } from "@/lib/dates";
import { formatINR, formatPercent, formatQty } from "@/lib/money";
import { can } from "@/lib/permissions";
import { QUOTATION_STATUSES, QUOTATION_STATUS_META } from "@/lib/status";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { getDashboard, getPendingFollowUps, getRecentActivity } from "@/server/services/dashboard";
import { listActiveMembers } from "@/server/services/members";

export const metadata: Metadata = { title: "Dashboard" };

const BANNERS: Record<string, { tone: "success" | "error"; text: string }> = {
  welcome: { tone: "success", text: "Your workspace is ready. Welcome to Quotexa!" },
  joined: { tone: "success", text: "You've joined the team." },
  denied: { tone: "error", text: "You don't have permission to open that page." },
  password: { tone: "success", text: "Your password has been updated." },
};

function daysUntil(iso: string) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - new Date().getTime()) / 86400000));
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, membership } = await requireOrg();
  const params = await searchParams;
  const banner = Object.keys(BANNERS).find((k) => params[k]);
  const range = resolveRange(params.range, params.from, params.to);
  const org = membership.organizationId;
  const supabase = await createClient();

  // Every figure on this page is computed from database rows (RLS applies).
  const [d, activity, followUps, members, subscription] = await Promise.all([
    getDashboard(org, range.from, range.to),
    getRecentActivity(org, 8),
    getPendingFollowUps(org, 6),
    listActiveMembers(org),
    supabase.from("organization_subscriptions").select("status, trial_ends_at, plan:subscription_plans!organization_subscriptions_plan_id_fkey(name)").eq("organization_id", org).maybeSingle(),
  ]);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const sub = subscription.data as { status: string; trial_ends_at: string | null; plan: { name: string } | null } | null;
  const trialDaysLeft = sub?.status === "trialing" && sub.trial_ends_at ? daysUntil(sub.trial_ends_at) : null;
  const scope = can(membership.role, "quotations.view_all") ? "across your organization" : "for your quotations";

  const countTiles = [
    { label: "Total quotations", value: d.total, hint: "Dated in this range" },
    { label: "Drafts", value: d.counts.draft },
    { label: "Pending approval", value: d.counts.pending_approval },
    { label: "Sent", value: d.sentCount, hint: "Sent or viewed" },
    { label: "Accepted", value: d.counts.accepted },
    { label: "Rejected", value: d.counts.rejected },
    { label: "Expiring in 7 days", value: d.expiring.length, hint: "Open quotations about to expire" },
  ];
  const moneyTiles = [
    { label: "Total quoted value", value: formatINR(d.quoted), n: Number(d.quoted), kind: "inr" as const, hint: "Grand total of quotations in range, excluding drafts and cancelled" },
    { label: "Accepted value", value: formatINR(d.acceptedValue), n: Number(d.acceptedValue), kind: "inr" as const, hint: "Quotations accepted in this range" },
    { label: "Converted revenue", value: formatINR(d.revenue), n: Number(d.revenue), kind: "inr" as const, hint: "Payments received in this range" },
    { label: "Outstanding payments", value: formatINR(d.outstanding), n: Number(d.outstanding), kind: "inr" as const, hint: "Accepted quotations not yet paid, all time" },
    { label: "Conversion rate", value: d.conversion === null ? "—" : formatPercent(d.conversion), n: d.conversion === null ? NaN : Number(d.conversion), kind: "percent" as const, hint: "Accepted ÷ (accepted + rejected + expired)" },
  ];
  const maxStatus = Math.max(1, ...QUOTATION_STATUSES.map((s) => d.counts[s]));

  return (
    <>
      {banner && <Alert tone={BANNERS[banner].tone} className="mb-6">{BANNERS[banner].text}</Alert>}
      {sub && ["expired", "cancelled", "past_due"].includes(sub.status) && (
        <Alert tone="error" className="mb-6">
          {sub.status === "past_due" ? "Your last subscription payment failed." : "Your free trial or plan has ended, so creating and sending quotations is paused. Your data is safe."}{" "}
          {can(membership.role, "org.update") ? <Link href="/settings/billing" className="font-medium underline">Go to Plan and billing</Link> : "Please ask the owner to choose a plan."}
        </Alert>
      )}
      <PageHeader
        title={`Good to see you, ${user.fullName.split(" ")[0] || "there"}`}
        description={`${membership.organizationName} · ${formatDate(range.from)} to ${formatDate(range.to)}, ${scope}`}
        actions={sub && (
          <Badge tone={sub.status === "trialing" ? "info" : sub.status === "active" ? "success" : "warning"} className="text-sm">
            {sub.plan?.name ?? "Plan"} · {trialDaysLeft !== null ? `trial, ${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left` : sub.status.replace("_", " ")}
          </Badge>
        )}
      />

      <div className="mb-6">
        <Suspense>
          <DateRangeFilter preset={range.preset} from={range.from} to={range.to} />
        </Suspense>
      </div>

      <section aria-label="Money" className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {moneyTiles.map((t) => (
          <Card key={t.label}>
            <CardContent>
              <p className="flex items-center gap-1 text-sm text-ink-muted" title={t.hint}>
                {t.label}<Info className="size-3.5 text-ink-subtle" aria-label={t.hint} />
              </p>
              <p className="tabular mt-1 truncate text-xl font-semibold text-navy-900"><CountUp value={t.n} display={t.value} kind={t.kind} /></p>
            </CardContent>
          </Card>
        ))}
      </section>

      <section aria-label="Quotation counts" className="stagger mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
        {countTiles.map((t) => (
          <Card key={t.label}>
            <CardContent className="py-4">
              <p className="text-xs text-ink-muted" title={t.hint}>{t.label}</p>
              <p className="tabular mt-1 text-2xl font-semibold text-navy-900"><CountUp value={t.value} display={t.value.toLocaleString("en-IN")} /></p>
            </CardContent>
          </Card>
        ))}
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Payments received per month</CardTitle></CardHeader>
          <CardContent><MonthlyRevenueChart months={d.months} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Quotations by status</CardTitle></CardHeader>
          <CardContent>
            {d.total === 0 ? (
              <p className="py-10 text-center text-sm text-ink-muted">No quotations in this range.</p>
            ) : (
              <ul className="space-y-2.5">
                {QUOTATION_STATUSES.map((s) => (
                  <li key={s} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-3 text-sm" title={`${QUOTATION_STATUS_META[s].label}: ${d.counts[s]}`}>
                    <span className="truncate text-ink-muted">{QUOTATION_STATUS_META[s].label}</span>
                    <span className="h-2.5 rounded-full bg-canvas">
                      <span className="block h-full origin-left animate-bar rounded-full bg-brand-600" style={{ width: `${(d.counts[s] / maxStatus) * 100}%` }} />
                    </span>
                    <span className="tabular text-right text-ink">{d.counts[s]}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Recent quotations</CardTitle></CardHeader>
          <CardContent>
            {d.recent.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-muted">No quotations yet. They will appear here as soon as your team creates them.</p>
            ) : (
              <ul className="stagger divide-y divide-line">
                {d.recent.map((q) => (
                  <li key={q.id}>
                    <Link href={`/quotations/${q.id}`} className="flex items-center justify-between gap-3 py-3 transition-colors duration-150 hover:bg-canvas/60">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{q.number} · {q.title}</p>
                        <p className="truncate text-xs text-ink-muted">{q.customer} · {formatDate(q.date)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="tabular text-sm text-ink">{formatINR(q.total)}</span>
                        <QuotationStatusBadge status={q.status} />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Pending follow-ups</CardTitle></CardHeader>
          <CardContent>
            {followUps.length === 0 && d.expiring.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-muted">Nothing pending. Nice work.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {followUps.map((f) => {
                  const c = f.customer as unknown as { name: string; company_name: string | null } | null;
                  const q = f.quotation as unknown as { number: string } | null;
                  const overdue = new Date(f.due_at) < new Date();
                  return (
                    <li key={f.id} className="flex gap-2">
                      <CalendarClock className={overdue ? "mt-0.5 size-4 shrink-0 text-red-600" : "mt-0.5 size-4 shrink-0 text-ink-subtle"} aria-hidden />
                      <div className="min-w-0">
                        <p className="truncate text-ink">{c?.company_name || c?.name || "Follow-up"}{q ? ` · ${q.number}` : ""}</p>
                        <p className={overdue ? "text-xs text-red-700" : "text-xs text-ink-muted"}>{overdue ? "Overdue · " : ""}{formatDateTime(f.due_at)}{f.assigned_to ? ` · ${names.get(f.assigned_to) ?? ""}` : ""}</p>
                      </div>
                    </li>
                  );
                })}
                {d.expiring.map((q) => (
                  <li key={q.id} className="flex gap-2">
                    <CalendarClock className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                    <Link href={`/quotations/${q.id}`} className="min-w-0 hover:underline">
                      <p className="truncate text-ink">{q.number} expires {formatDate(q.valid_until)}</p>
                      <p className="text-xs text-ink-muted">{formatINR(q.grand_total)}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Top customers</CardTitle></CardHeader>
          <CardContent>
            {d.topCustomers.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-muted">No accepted quotations in this range.</p>
            ) : (
              <ol className="space-y-2 text-sm">
                {d.topCustomers.map((c) => (
                  <li key={c.id} className="flex justify-between gap-3">
                    <Link href={`/customers/${c.id}`} className="truncate text-ink hover:underline">{c.name}</Link>
                    <span className="tabular shrink-0 text-ink">{formatINR(c.value)}</span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Top-selling products</CardTitle></CardHeader>
          <CardContent>
            {d.topProducts.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-muted">No accepted quotations in this range.</p>
            ) : (
              <ol className="space-y-2 text-sm">
                {d.topProducts.map((p) => (
                  <li key={p.id} className="flex justify-between gap-3">
                    <Link href={`/products/${p.id}`} className="truncate text-ink hover:underline">{p.name}</Link>
                    <span className="tabular shrink-0 text-ink-muted">{formatQty(p.qty)} · <span className="text-ink">{formatINR(p.value)}</span></span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Recent activity</CardTitle>
            <Link href="/customers" className="flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">Customers <ArrowRight className="size-3" aria-hidden /></Link>
          </CardHeader>
          <CardContent>
            <Timeline
              items={activity.map((a) => ({ id: a.id, at: a.created_at, title: activityLabel(a.entity_type, a.action), actor: a.actor_id ? names.get(a.actor_id) ?? null : a.actor_type === "customer" ? "Customer" : null }))}
              empty="No activity yet."
            />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
