import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CancelPlan, PlanPicker, type PlanCard } from "@/features/billing/plan-picker";
import { daysUntil, formatDate } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { describeFeatures, describeLimits, PLAN_LIMITS, SUBSCRIPTION_STATUS_LABELS } from "@/lib/plans";
import { requirePagePermission } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { isRazorpayConfigured } from "@/server/integrations/razorpay";

export const metadata: Metadata = { title: "Plan and billing" };

export default async function BillingPage() {
  const { membership } = await requirePagePermission("org.update");
  const org = membership.organizationId;
  const supabase = await createClient();
  const [{ data: sub }, { data: plans }, { data: usage }] = await Promise.all([
    supabase.from("organization_subscriptions").select("status, billing_cycle, trial_ends_at, current_period_end, cancel_at_period_end, pending_plan_id, razorpay_subscription_url, plan:subscription_plans!organization_subscriptions_plan_id_fkey(id, name, limits)").eq("organization_id", org).maybeSingle(),
    supabase.from("subscription_plans").select("id, name, description, price_monthly, price_yearly, limits, features").eq("is_public", true).is("archived_at", null).order("sort_order"),
    supabase.rpc("org_usage", { p_org: org }),
  ]);
  const plan = sub?.plan as unknown as { id: string; name: string; limits: Record<string, number | null> } | null;
  const u = (usage ?? {}) as Record<string, number>;
  const isOwner = can(membership.role, "org.billing");
  const trialLeft = sub?.status === "trialing" && sub.trial_ends_at ? daysUntil(sub.trial_ends_at) : null;
  const cards: PlanCard[] = (plans ?? []).map((p) => ({
    id: p.id, name: p.name, description: p.description, priceMonthly: String(p.price_monthly), priceYearly: String(p.price_yearly),
    limits: describeLimits(p.limits as Record<string, unknown>), features: describeFeatures(p.features as Record<string, unknown>),
    current: p.id === plan?.id && sub?.status !== "expired" && sub?.status !== "cancelled", pending: p.id === sub?.pending_plan_id, trial: sub?.status === "trialing",
  }));

  return (
    <>
      <PageHeader title="Plan and billing" description="Your plan, what you're using, and upgrades." />
      {sub?.status === "cancelled" && <Alert tone="error" className="mb-6">Your subscription was cancelled, so creating and sending quotations is paused. Choose a plan below to carry on. Your data is safe.</Alert>}
      {sub?.status === "expired" && <Alert tone="error" className="mb-6">Your {plan?.name ?? ""} {sub.trial_ends_at ? "trial" : "plan"} has ended, so creating and sending quotations is paused. Choose a plan below to carry on. Your data is safe and you can still see everything.</Alert>}
      {sub?.status === "past_due" && <Alert tone="error" className="mb-6">Razorpay could not collect your last payment. Please update your payment method from the link in Razorpay&apos;s email to keep your plan.</Alert>}
      {sub?.pending_plan_id && sub.razorpay_subscription_url && isOwner && <Alert className="mb-6">Your upgrade is waiting for payment. <a className="font-medium underline" href={sub.razorpay_subscription_url}>Complete payment on Razorpay</a>. Your plan changes as soon as Razorpay confirms it.</Alert>}

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Current plan</CardTitle></CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <div className="flex items-center gap-2"><span className="text-xl font-semibold text-navy-900">{plan?.name ?? "No plan"}</span>{sub && <Badge tone={sub.status === "active" ? "success" : sub.status === "trialing" ? "info" : "danger"}>{SUBSCRIPTION_STATUS_LABELS[sub.status] ?? sub.status}</Badge>}</div>
            {trialLeft !== null && <p className="text-ink-muted">{trialLeft} day{trialLeft === 1 ? "" : "s"} left in your free trial (ends {formatDate(sub!.trial_ends_at)}). Choose a plan before then to keep creating and sending quotations.</p>}
            {sub?.status === "active" && sub.current_period_end && <p className="text-ink-muted">{sub.cancel_at_period_end ? "Ends" : "Renews"} on {formatDate(sub.current_period_end)} · billed {sub.billing_cycle}.</p>}
            {isOwner && sub?.status === "active" && sub.current_period_end && !sub.cancel_at_period_end && <div><CancelPlan /></div>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Usage</CardTitle></CardHeader>
          <CardContent className="grid gap-3 text-sm">
            {PLAN_LIMITS.map((l) => {
              const limit = plan?.limits?.[l.key];
              const used = Number(u[l.usageKey] ?? 0);
              const pct = typeof limit === "number" && limit > 0 ? Math.min(100, (used * 100) / limit) : 0;
              const name = { max_users: "Team members (incl. invites)", max_quotations_per_month: "Quotations this month", max_products: "Products", max_storage_mb: "Storage" }[l.key];
              return (
                <div key={l.key}>
                  <div className="flex justify-between"><span>{name}</span><span className="tabular text-ink-muted">{used.toLocaleString("en-IN")}{l.unit ? ` ${l.unit}` : ""} / {typeof limit === "number" ? `${limit.toLocaleString("en-IN")}${l.unit ? ` ${l.unit}` : ""}` : "unlimited"}</span></div>
                  {typeof limit === "number" && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={name}><div className={pct >= 90 ? "h-full bg-red-600" : "h-full bg-brand-600"} style={{ width: `${pct}%` }} /></div>}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <h2 className="mb-3 text-lg font-semibold text-navy-900">Plans</h2>
      {!isOwner && <p className="mb-3 text-sm text-ink-muted">Only the owner can change the plan.</p>}
      <PlanPicker plans={cards} canChange={isOwner} initialCycle={(sub?.billing_cycle as "monthly" | "yearly") ?? "monthly"} />
      {!isRazorpayConfigured() && cards.some((c) => Number(c.priceMonthly) > 0 || Number(c.priceYearly) > 0) && <p className="mt-4 text-sm text-ink-muted">Online payment for paid plans is being set up. To upgrade now, contact support.</p>}
      <p className="mt-4 text-xs text-ink-subtle">Prices include GST where applicable. Paid plans are billed through Razorpay; Quotexa never sees your card details.</p>
    </>
  );
}
