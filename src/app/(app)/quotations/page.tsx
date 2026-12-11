import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { QuotationStatusBadge } from "@/components/feedback/status-badge";
import { FilterSelect, SearchBox } from "@/components/data-table/filters";
import { Pagination, parsePage } from "@/components/data-table/pagination";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { can } from "@/lib/permissions";
import { QUOTATION_STATUSES, QUOTATION_STATUS_META } from "@/lib/status";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { ilikeTerm, orIlike } from "@/server/db/search";
import { listActiveMembers } from "@/server/services/members";

export const metadata: Metadata = { title: "Quotations" };
const PAGE_SIZE = 25;
type SP = { q?: string; status?: string; owner?: string; customer?: string; page?: string; deleted?: string };

export default async function QuotationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { membership } = await requireOrg();
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const supabase = await createClient();
  const viewAll = can(membership.role, "quotations.view_all");

  let query = supabase
    .from("quotations")
    .select("id, number, title, status, grand_total, quote_date, valid_until, owner_id, customer:customers(id, name, company_name)", { count: "exact" })
    .eq("organization_id", membership.organizationId)
    .is("deleted_at", null);
  if ((QUOTATION_STATUSES as readonly string[]).includes(sp.status ?? "")) query = query.eq("status", sp.status!);
  if (viewAll && sp.owner && /^[0-9a-f-]{36}$/.test(sp.owner)) query = query.eq("owner_id", sp.owner);
  if (sp.customer && /^[0-9a-f-]{36}$/.test(sp.customer)) query = query.eq("customer_id", sp.customer);
  const term = ilikeTerm(sp.q);
  if (term) query = query.or(orIlike(["number", "title"], term));

  const [{ data, count, error }, members] = await Promise.all([
    query.order("created_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    viewAll ? listActiveMembers(membership.organizationId) : Promise.resolve([]),
  ]);
  if (error) throw new Error(`Could not load quotations: ${error.message}`);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const filtered = Boolean(term || sp.status || sp.owner || sp.customer);
  const canCreate = can(membership.role, "quotations.create");

  return (
    <>
      {sp.deleted && <Alert tone="success" className="mb-6">Draft deleted.</Alert>}
      <PageHeader
        title="Quotations"
        description={viewAll ? "Every quotation in your business." : "Quotations you own."}
        actions={canCreate && <Button asChild><Link href="/quotations/new"><Plus /> New quotation</Link></Button>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <SearchBox placeholder="Search number or title" className="w-full sm:w-72" />
        <FilterSelect name="status" label="Status" options={QUOTATION_STATUSES.map((s) => ({ value: s, label: QUOTATION_STATUS_META[s].label }))} />
        {viewAll && <FilterSelect name="owner" label="Owner" options={members.map((m) => ({ value: m.id, label: m.name }))} />}
      </div>
      {(data ?? []).length === 0 ? (
        <EmptyState
          icon={FileText}
          title={filtered ? "No quotations match these filters" : "No quotations yet"}
          description={filtered ? "Try a different search or clear the filters." : "Create your first quotation: pick a customer, add items, and Quotexa works out discounts and GST."}
          action={!filtered && canCreate && <Button asChild><Link href="/quotations/new"><Plus /> New quotation</Link></Button>}
        />
      ) : (
        <Card>
          <Table>
            <THead><TR><TH>Quotation</TH><TH className="hidden md:table-cell">Customer</TH><TH className="hidden lg:table-cell">Date</TH>{viewAll && <TH className="hidden xl:table-cell">Owner</TH>}<TH className="text-right">Total</TH><TH className="hidden sm:table-cell">Status</TH></TR></THead>
            <TBody>
              {data!.map((q) => {
                const c = q.customer as unknown as { name: string; company_name: string | null } | null;
                return (
                  <TR key={q.id}>
                    <TD>
                      <Link href={`/quotations/${q.id}`} className="font-medium text-ink hover:text-brand-600">{q.number}</Link>
                      <p className="max-w-40 truncate text-xs text-ink-muted sm:max-w-64">{q.title}</p>
                      <div className="mt-1 sm:hidden"><QuotationStatusBadge status={q.status} /></div>
                    </TD>
                    <TD className="hidden md:table-cell">{c?.company_name || c?.name}</TD>
                    <TD className="hidden lg:table-cell"><p>{formatDate(q.quote_date)}</p><p className="text-xs text-ink-muted">Valid to {formatDate(q.valid_until)}</p></TD>
                    {viewAll && <TD className="hidden xl:table-cell">{names.get(q.owner_id) ?? "Former member"}</TD>}
                    <TD className="tabular text-right">{formatINR(q.grand_total)}</TD>
                    <TD className="hidden sm:table-cell"><QuotationStatusBadge status={q.status} /></TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/quotations" params={sp as Record<string, string | undefined>} />
        </Card>
      )}
    </>
  );
}
