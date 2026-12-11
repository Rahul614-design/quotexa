import type { Metadata } from "next";
import Link from "next/link";
import { IndianRupee } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { FilterSelect } from "@/components/data-table/filters";
import { Pagination, parsePage } from "@/components/data-table/pagination";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { DateRangeFilter } from "@/features/dashboard/date-filter";
import { formatDate, resolveRange } from "@/lib/dates";
import { formatINR, sum } from "@/lib/money";
import { PAYMENT_MODE_LABELS, PAYMENT_MODES } from "@/lib/validation/payment";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";

export const metadata: Metadata = { title: "Payments" };
const PAGE_SIZE = 25;
const STATUS: Record<string, { label: string; tone: "success" | "neutral" | "warning" | "danger" }> = {
  captured: { label: "Received", tone: "success" },
  pending: { label: "Link open", tone: "warning" },
  void: { label: "Void", tone: "neutral" },
  failed: { label: "Link closed", tone: "neutral" },
  refunded: { label: "Refunded", tone: "danger" },
};

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { membership } = await requireOrg();
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const range = resolveRange(sp.range ?? "month", sp.from, sp.to);
  const org = membership.organizationId;
  const supabase = await createClient();
  const status = ["pending", "void", "all"].includes(sp.status ?? "") ? sp.status! : "captured";
  const mode = [...PAYMENT_MODES.map((m) => m.value), "razorpay"].includes(sp.mode as never) ? sp.mode! : null;

  // Range is applied to the payment date in India time. Open links have no payment date yet, so they are listed regardless of range.
  const fromTs = `${range.from}T00:00:00+05:30`;
  const toTs = `${range.to}T23:59:59.999+05:30`;
  let query = supabase
    .from("payments")
    .select("id, amount, paid_at, mode, reference, status, receipt_number, is_advance, quotation:quotations(id, number), customer:customers(id, name, company_name)", { count: "exact" })
    .eq("organization_id", org);
  if (status !== "all") query = query.eq("status", status);
  if (status !== "pending") query = query.gte("paid_at", fromTs).lte("paid_at", toTs);
  if (mode) query = query.eq("mode", mode);

  let totalQuery = supabase.from("payments").select("amount").eq("organization_id", org).eq("status", "captured").gte("paid_at", fromTs).lte("paid_at", toTs);
  if (mode) totalQuery = totalQuery.eq("mode", mode);

  const [{ data, count, error }, totals] = await Promise.all([
    query.order("paid_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    totalQuery.limit(10000),
  ]);
  if (error) throw new Error(`Could not load payments: ${error.message}`);
  const received = sum((totals.data ?? []).map((t) => t.amount));

  return (
    <>
      <PageHeader title="Payments" description="Money received against quotations, with receipts. Record payments from a quotation." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <DateRangeFilter preset={range.preset} from={range.from} to={range.to} />
        <FilterSelect name="status" label="Status" allLabel="Received" options={[{ value: "pending", label: "Open payment links" }, { value: "void", label: "Void" }, { value: "all", label: "Everything" }]} />
        <FilterSelect name="mode" label="Mode" allLabel="All modes" options={[...PAYMENT_MODES.map((m) => ({ value: m.value, label: m.label })), { value: "razorpay", label: "Razorpay (online)" }]} />
      </div>
      <Card className="mb-4"><CardContent className="flex flex-wrap items-baseline gap-x-6 gap-y-1 pt-5">
        <p className="text-sm text-ink-muted">Received {formatDate(range.from)} to {formatDate(range.to)}{mode ? ` · ${PAYMENT_MODE_LABELS[mode]}` : ""}</p>
        <p className="tabular text-2xl font-semibold text-navy-900">{formatINR(received.toFixed(2))}</p>
      </CardContent></Card>
      {(data ?? []).length === 0 ? (
        <EmptyState icon={IndianRupee} title="No payments here" description="Open an accepted quotation and use “Record payment” when money comes in." />
      ) : (
        <Card>
          <Table>
            <THead><TR><TH>Date</TH><TH>Customer</TH><TH className="hidden md:table-cell">Mode</TH><TH className="text-right">Amount</TH><TH className="hidden sm:table-cell">Status</TH><TH className="hidden sm:table-cell" /></TR></THead>
            <TBody>
              {data!.map((p) => {
                const q = p.quotation as unknown as { id: string; number: string } | null;
                const c = p.customer as unknown as { id: string; name: string; company_name: string | null } | null;
                const st = STATUS[p.status] ?? STATUS.void;
                return (
                  <TR key={p.id}>
                    <TD><p>{p.status === "pending" ? "—" : formatDate(p.paid_at)}</p><p className="text-xs text-ink-muted">{p.receipt_number}{p.is_advance ? " · advance" : ""}</p></TD>
                    <TD>{c && <Link href={`/customers/${c.id}`} className="font-medium hover:text-brand-600">{c.company_name || c.name}</Link>}{q && <p className="text-xs"><Link href={`/quotations/${q.id}`} className="text-brand-600 hover:underline">{q.number}</Link></p>}</TD>
                    <TD className="hidden md:table-cell"><p>{PAYMENT_MODE_LABELS[p.mode] ?? p.mode}</p>{p.reference && <p className="text-xs text-ink-muted">{p.reference}</p>}</TD>
                    <TD className="text-right">
                      <p className="tabular whitespace-nowrap font-medium">{formatINR(p.amount)}</p>
                      {p.receipt_number && (p.status === "captured" || p.status === "void") && <a href={`/payments/${p.id}/receipt`} target="_blank" rel="noopener" className="text-xs text-brand-600 hover:underline sm:hidden">Receipt</a>}
                    </TD>
                    <TD className="hidden sm:table-cell"><Badge tone={st.tone}>{st.label}</Badge></TD>
                    <TD className="hidden text-right sm:table-cell">{p.receipt_number && (p.status === "captured" || p.status === "void") && <a href={`/payments/${p.id}/receipt`} target="_blank" rel="noopener" className="text-sm text-brand-600 hover:underline">Receipt</a>}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/payments" params={sp} />
        </Card>
      )}
    </>
  );
}
