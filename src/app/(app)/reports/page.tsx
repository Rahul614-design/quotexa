import type { Metadata } from "next";
import Link from "next/link";
import { Download, Lock } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { FilterSelect } from "@/components/data-table/filters";
import { QuotationStatusBadge } from "@/components/feedback/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { DateRangeFilter } from "@/features/dashboard/date-filter";
import { MonthlyReportChart } from "@/features/reports/monthly-chart";
import { formatDate, resolveRange } from "@/lib/dates";
import { formatINR, formatPercent, formatQty } from "@/lib/money";
import { requireOrg } from "@/server/auth/session";
import { listActiveMembers } from "@/server/services/members";
import { conversionRate, loadSalesReport } from "@/server/services/reports";

export const metadata: Metadata = { title: "Reports" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const range = resolveRange(sp.range ?? "year", sp.from, sp.to);
  const [{ report: r, viewAll, advanced }, members] = await Promise.all([
    loadSalesReport(ctx, range.from, range.to, sp.owner),
    listActiveMembers(ctx.membership.organizationId),
  ]);
  const s = r.summary;
  const conv = conversionRate(s.cohort_accepted, Number(s.cohort_accepted) + Number(s.cohort_rejected) + Number(s.cohort_expired));
  const avgDiscount = Number(s.subtotal) > 0 ? (Number(s.discount_total) * 100) / Number(s.subtotal) : 0;
  const margin = Number(s.taxable_value) > 0 ? (Number(s.gross_profit) * 100) / Number(s.taxable_value) : null;
  const qs = new URLSearchParams(Object.entries({ range: sp.range ?? "year", from: sp.from, to: sp.to, owner: sp.owner }).filter(([, v]) => v) as [string, string][]).toString();
  const csv = (section: string) => (
    <a href={`/reports/export?section=${section}&${qs}`} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"><Download className="size-3.5" /> CSV</a>
  );
  const head = (title: string, section?: string, note?: string) => (
    <CardHeader className="flex flex-row items-center justify-between gap-2">
      <div><CardTitle>{title}</CardTitle>{note && <p className="mt-0.5 text-xs text-ink-muted">{note}</p>}</div>
      {section && csv(section)}
    </CardHeader>
  );
  const locked = (title: string) => (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="flex items-center gap-2 text-sm text-ink-muted"><Lock className="size-4" /> Available on the Business plan.</CardContent>
    </Card>
  );
  const empty = (cols: number, text = "Nothing in this range.") => <TR><TD colSpan={cols} className="py-6 text-center text-ink-muted">{text}</TD></TR>;
  const tiles = [
    { label: "Value quoted", value: formatINR(s.created_value), hint: `${s.created_count} quotations dated in range` },
    { label: "Value accepted", value: formatINR(s.accepted_value), hint: `${s.accepted_count} accepted in range` },
    { label: "Conversion rate", value: conv === null ? "—" : formatPercent(conv), hint: "Accepted ÷ (accepted + rejected + expired), quotations dated in range" },
    { label: "Payments received", value: formatINR(s.collected), hint: "Received in range" },
    { label: "Outstanding", value: formatINR(s.outstanding), hint: "Balance on all accepted quotations, today" },
    advanced ? { label: "Gross profit", value: formatINR(s.gross_profit), hint: margin === null ? "On accepted value" : `${formatPercent(margin)} margin on accepted value (ex GST)` } : { label: "Average discount", value: formatPercent(avgDiscount), hint: "Across quotations dated in range" },
  ];

  return (
    <>
      <PageHeader title="Reports" description={viewAll ? "Sales, conversion, payments and profit for your business." : "Your own quotations, conversions and payments."} />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <DateRangeFilter preset={range.preset} from={range.from} to={range.to} />
        {viewAll && <FilterSelect name="owner" label="Salesperson" allLabel="Everyone" options={members.map((m) => ({ value: m.id, label: m.name }))} />}
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {tiles.map((t) => (
          <Card key={t.label}><CardContent className="pt-5">
            <p className="text-sm text-ink-muted">{t.label}</p>
            <p className="tabular mt-1 text-2xl font-semibold text-navy-900">{t.value}</p>
            <p className="mt-1 text-xs text-ink-subtle">{t.hint}</p>
          </CardContent></Card>
        ))}
      </div>

      <div className="grid gap-6">
        <Card>
          {head("Monthly sales", "monthly")}
          <CardContent>
            <MonthlyReportChart rows={r.monthly.map((m) => ({ label: monthLabel(m.month), accepted: Number(m.accepted_value), collected: Number(m.collected) }))} />
          </CardContent>
          <details className="border-t border-line px-4 py-3 text-sm">
            <summary className="cursor-pointer text-ink-muted">Show as table</summary>
            <Table>
              <THead><TR><TH>Month</TH><TH className="text-right">Created</TH><TH className="text-right">Value quoted</TH><TH className="text-right">Value accepted</TH><TH className="text-right">Received</TH></TR></THead>
              <TBody>{r.monthly.map((m) => <TR key={m.month}><TD>{monthLabel(m.month)}</TD><TD className="tabular text-right">{m.created_count}</TD><TD className="tabular text-right">{formatINR(m.created_value)}</TD><TD className="tabular text-right">{formatINR(m.accepted_value)}</TD><TD className="tabular text-right">{formatINR(m.collected)}</TD></TR>)}</TBody>
            </Table>
          </details>
        </Card>

        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            {head("Revenue by customer", "customers", "Accepted in range, top 25")}
            <Table>
              <THead><TR><TH>Customer</TH><TH className="text-right">Accepted</TH><TH className="text-right">Value</TH><TH className="hidden text-right sm:table-cell">Received</TH></TR></THead>
              <TBody>{r.by_customer.length === 0 ? empty(4) : r.by_customer.map((c) => <TR key={c.id}><TD><Link href={`/customers/${c.id}`} className="font-medium hover:text-brand-600">{c.name}</Link></TD><TD className="tabular text-right">{c.count}</TD><TD className="tabular text-right">{formatINR(c.value)}</TD><TD className="tabular hidden text-right sm:table-cell">{formatINR(c.paid)}</TD></TR>)}</TBody>
            </Table>
          </Card>

          {advanced ? (
            <Card>
              {head("Revenue by product", "products", "Accepted in range, before GST, top 25")}
              <Table>
                <THead><TR><TH>Product</TH><TH className="text-right">Qty</TH><TH className="text-right">Revenue</TH><TH className="hidden text-right sm:table-cell">Profit</TH></TR></THead>
                <TBody>{r.by_product.length === 0 ? empty(4) : r.by_product.map((p, i) => <TR key={p.id ?? `c${i}`}><TD>{p.id ? <Link href={`/products/${p.id}`} className="font-medium hover:text-brand-600">{p.name}</Link> : <span>{p.name} <span className="text-xs text-ink-subtle">(custom)</span></span>}</TD><TD className="tabular text-right">{formatQty(p.quantity)}</TD><TD className="tabular text-right">{formatINR(p.revenue)}</TD><TD className="tabular hidden text-right sm:table-cell">{formatINR(p.profit)}</TD></TR>)}</TBody>
              </Table>
            </Card>
          ) : locked("Revenue by product")}
        </div>

        {viewAll && (advanced ? (
          <Card>
            {head("Sales team", "salespeople", "Conversion counts quotations dated in range that were accepted, rejected or expired")}
            <Table>
              <THead><TR><TH>Salesperson</TH><TH className="text-right">Created</TH><TH className="hidden text-right md:table-cell">Value quoted</TH><TH className="text-right">Accepted value</TH><TH className="text-right">Conversion</TH><TH className="hidden text-right md:table-cell">Avg discount</TH><TH className="hidden text-right lg:table-cell">Gross profit</TH></TR></THead>
              <TBody>{r.by_owner.length === 0 ? empty(7) : r.by_owner.map((o) => { const c = conversionRate(o.cohort_accepted, o.cohort_closed); return <TR key={o.id}><TD className="font-medium">{o.name}</TD><TD className="tabular text-right">{o.created_count}</TD><TD className="tabular hidden text-right md:table-cell">{formatINR(o.created_value)}</TD><TD className="tabular text-right">{formatINR(o.accepted_value)}</TD><TD className="tabular text-right">{c === null ? "—" : formatPercent(c)}</TD><TD className="tabular hidden text-right md:table-cell">{formatPercent(o.avg_discount)}</TD><TD className="tabular hidden text-right lg:table-cell">{formatINR(o.profit)}</TD></TR>; })}</TBody>
            </Table>
          </Card>
        ) : locked("Sales team"))}

        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            {head("Discount analysis", undefined, `Quotations dated in range. Discounts given: ${formatINR(s.discount_total)} (${formatPercent(avgDiscount)} of list value)`)}
            <Table>
              <THead><TR><TH>Total discount</TH><TH className="text-right">Quotations</TH><TH className="text-right">Value</TH></TR></THead>
              <TBody>{r.discount_bands.map((b) => <TR key={b.band}><TD>{b.band}</TD><TD className="tabular text-right">{b.count}</TD><TD className="tabular text-right">{formatINR(b.value)}</TD></TR>)}</TBody>
            </Table>
          </Card>
          <Card>
            {head("Outstanding payments", "outstanding", "Accepted quotations with a balance, today")}
            <Table>
              <THead><TR><TH>Quotation</TH><TH className="text-right">Total</TH><TH className="text-right">Balance</TH></TR></THead>
              <TBody>{r.outstanding.length === 0 ? empty(3, "Nothing outstanding.") : r.outstanding.slice(0, 15).map((q) => <TR key={q.id}><TD><Link href={`/quotations/${q.id}`} className="font-medium hover:text-brand-600">{q.number}</Link><p className="text-xs text-ink-muted">{q.customer} · accepted {formatDate(q.accepted_on)}</p></TD><TD className="tabular text-right">{formatINR(q.grand_total)}</TD><TD className="tabular text-right font-medium">{formatINR(q.balance)}</TD></TR>)}</TBody>
            </Table>
            {r.outstanding.length > 15 && <p className="px-4 py-3 text-xs text-ink-muted">Showing 15 of {r.outstanding.length}. Download the CSV for all.</p>}
          </Card>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            {head("Pending quotations", "pending", "Waiting for approval or the customer, soonest expiry first")}
            <Table>
              <THead><TR><TH>Quotation</TH><TH>Status</TH><TH className="text-right">Total</TH></TR></THead>
              <TBody>{r.pending.length === 0 ? empty(3, "No pending quotations.") : r.pending.slice(0, 15).map((q) => <TR key={q.id}><TD><Link href={`/quotations/${q.id}`} className="font-medium hover:text-brand-600">{q.number}</Link><p className="text-xs text-ink-muted">{q.customer} · valid until {formatDate(q.valid_until)}</p></TD><TD><QuotationStatusBadge status={q.status} /></TD><TD className="tabular text-right">{formatINR(q.grand_total)}</TD></TR>)}</TBody>
            </Table>
          </Card>
          <Card>
            {head("Expired quotations", "expired", "Validity ended in range")}
            <Table>
              <THead><TR><TH>Quotation</TH><TH className="text-right">Total</TH></TR></THead>
              <TBody>{r.expired.length === 0 ? empty(2, "None expired in this range.") : r.expired.slice(0, 15).map((q) => <TR key={q.id}><TD><Link href={`/quotations/${q.id}`} className="font-medium hover:text-brand-600">{q.number}</Link><p className="text-xs text-ink-muted">{q.customer} · {formatDate(q.valid_until)}</p></TD><TD className="tabular text-right">{formatINR(q.grand_total)}</TD></TR>)}</TBody>
            </Table>
          </Card>
        </div>
      </div>
    </>
  );
}
