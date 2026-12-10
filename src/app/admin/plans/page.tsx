import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { PlanDialog, type AdminPlan } from "@/features/admin/admin-forms";
import { formatINR } from "@/lib/money";
import { describeLimits } from "@/lib/plans";
import { requirePlatformAdmin } from "@/server/auth/platform-admin";
import { createClient } from "@/server/db/server";

export const metadata = { title: "Plans" };

export default async function AdminPlans() {
  await requirePlatformAdmin();
  // Read with the admin's own session: the platform-admin policy lets them see archived and hidden plans too.
  const { data, error } = await (await createClient()).from("subscription_plans").select("*").order("sort_order");
  if (error) throw new Error(`Could not load plans: ${error.message}`);
  const plans = (data ?? []) as AdminPlan[];
  return (
    <>
      <PageHeader title="Plans" description="Prices, limits and features. Paid plans need Razorpay plan ids before customers can buy them online." actions={<PlanDialog />} />
      <Card>
        <Table>
          <THead><TR><TH>Plan</TH><TH className="text-right">Monthly</TH><TH className="text-right">Yearly</TH><TH className="hidden lg:table-cell">Limits</TH><TH>Status</TH><TH /></TR></THead>
          <TBody>
            {plans.map((p) => (
              <TR key={p.id}>
                <TD><p className="font-medium">{p.name}</p><p className="text-xs text-ink-muted">{p.code}{p.trial_days ? ` · ${p.trial_days}-day trial` : ""}</p></TD>
                <TD className="tabular text-right">{formatINR(p.price_monthly)}</TD>
                <TD className="tabular text-right">{formatINR(p.price_yearly)}</TD>
                <TD className="hidden text-xs text-ink-muted lg:table-cell">{describeLimits(p.limits).join(" · ")}</TD>
                <TD className="flex flex-wrap gap-1">{p.archived_at ? <Badge tone="neutral">Archived</Badge> : p.is_public ? <Badge tone="success">Public</Badge> : <Badge tone="warning">Hidden</Badge>}{(Number(p.price_monthly) > 0 && !p.razorpay_plan_id_monthly) || (Number(p.price_yearly) > 0 && !p.razorpay_plan_id_yearly) ? <Badge tone="warning">Needs Razorpay id</Badge> : null}</TD>
                <TD className="text-right"><PlanDialog plan={p} /></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </>
  );
}
