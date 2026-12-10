import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { FilterSelect, SearchBox } from "@/components/data-table/filters";
import { Pagination, parsePage } from "@/components/data-table/pagination";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDate } from "@/lib/dates";
import { SUBSCRIPTION_STATUS_LABELS } from "@/lib/plans";
import { requirePlatformAdmin } from "@/server/auth/platform-admin";
import { createAdminClient } from "@/server/db/admin";

export const metadata = { title: "Organizations" };
const PAGE_SIZE = 30;

export default async function AdminOrganizations({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const admin = createAdminClient();
  let query = admin
    .from("organizations")
    .select("id, name, slug, city, status, created_at, onboarding_completed_at, subscription:organization_subscriptions(status, trial_ends_at, plan:subscription_plans!organization_subscriptions_plan_id_fkey(name))", { count: "exact" })
    .is("deleted_at", null);
  const q = (sp.q ?? "").trim().replace(/[%,()]/g, " ").slice(0, 80);
  if (q) query = query.or(`name.ilike.%${q}%,slug.ilike.%${q}%,city.ilike.%${q}%`);
  if (sp.status === "active" || sp.status === "suspended") query = query.eq("status", sp.status);
  const { data, count, error } = await query.order("created_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw new Error(`Could not load organizations: ${error.message}`);

  return (
    <>
      <PageHeader title="Organizations" description={`${count ?? 0} businesses`} />
      <div className="mb-4 flex flex-wrap gap-2">
        <SearchBox placeholder="Search name, slug or city" className="w-72" />
        <FilterSelect name="status" label="Status" allLabel="All" options={[{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }]} />
      </div>
      <Card>
        <Table>
          <THead><TR><TH>Organization</TH><TH>Plan</TH><TH className="hidden md:table-cell">Created</TH><TH>Status</TH></TR></THead>
          <TBody>
            {(data ?? []).map((o) => {
              const sub = (Array.isArray(o.subscription) ? o.subscription[0] : o.subscription) as unknown as { status: string; trial_ends_at: string | null; plan: { name: string } | null } | null;
              return (
                <TR key={o.id}>
                  <TD><Link href={`/admin/organizations/${o.id}`} className="font-medium hover:text-brand-600">{o.name}</Link><p className="text-xs text-ink-muted">{[o.slug, o.city].filter(Boolean).join(" · ")}{o.onboarding_completed_at ? "" : " · setup not finished"}</p></TD>
                  <TD>{sub ? <><p>{sub.plan?.name ?? "—"}</p><p className="text-xs text-ink-muted">{SUBSCRIPTION_STATUS_LABELS[sub.status] ?? sub.status}{sub.status === "trialing" && sub.trial_ends_at ? ` until ${formatDate(sub.trial_ends_at)}` : ""}</p></> : "—"}</TD>
                  <TD className="hidden md:table-cell">{formatDate(o.created_at)}</TD>
                  <TD><Badge tone={o.status === "active" ? "success" : "danger"}>{o.status === "active" ? "Active" : "Suspended"}</Badge></TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
        <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/admin/organizations" params={sp} />
      </Card>
    </>
  );
}
