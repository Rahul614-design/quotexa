import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { QuotationStatusBadge } from "@/components/feedback/status-badge";
import { Timeline } from "@/components/feedback/timeline";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { QuotationActions } from "@/features/quotations/actions-bar";
import { activityLabel } from "@/lib/activity-labels";
import { formatDate, formatDateTime } from "@/lib/dates";
import { stateName } from "@/lib/india";
import { formatINR, formatPercent, formatQty } from "@/lib/money";
import { can } from "@/lib/permissions";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { listActiveMembers } from "@/server/services/members";

export const metadata: Metadata = { title: "Quotation" };

export default async function QuotationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { user, membership } = await requireOrg();
  const org = membership.organizationId;
  const supabase = await createClient();
  const [{ data: q }, items, charges, versions, activity, members] = await Promise.all([
    supabase.from("quotations").select("*, customer:customers(id, name, company_name, email, phone, gstin)").eq("organization_id", org).eq("id", id).is("deleted_at", null).maybeSingle(),
    supabase.from("quotation_items").select("*").eq("organization_id", org).eq("quotation_id", id).order("position"),
    supabase.from("quotation_charges").select("*").eq("organization_id", org).eq("quotation_id", id).order("position"),
    supabase.from("quotation_versions").select("id, version, reason, created_at, created_by").eq("organization_id", org).eq("quotation_id", id).order("version", { ascending: false }),
    supabase.from("activity_logs").select("id, action, actor_id, actor_type, created_at, metadata").eq("organization_id", org).eq("entity_type", "quotation").eq("entity_id", id).order("created_at", { ascending: false }).limit(50),
    listActiveMembers(org),
  ]);
  if (!q) notFound();
  const names = new Map(members.map((m) => [m.id, m.name]));
  const c = q.customer as { id: string; name: string; company_name: string | null; email: string | null; phone: string | null; gstin: string | null } | null;
  const canEdit = q.owner_id === user.id || can(membership.role, "quotations.view_all");
  const lines = items.data ?? [];
  const included = lines.filter((l) => !l.is_optional);
  const optional = lines.filter((l) => l.is_optional);

  const itemTable = (rows: typeof lines) => (
    <Table>
      <THead><TR><TH className="w-8">#</TH><TH>Item</TH><TH className="text-right">Qty</TH><TH className="hidden text-right sm:table-cell">Rate</TH><TH className="hidden text-right md:table-cell">Discount</TH><TH className="hidden text-right md:table-cell">GST</TH><TH className="text-right">Amount</TH></TR></THead>
      <TBody>
        {rows.map((l, i) => {
          const disc = Number(l.list_price) * Number(l.quantity) - Number(l.taxable_amount);
          return (
            <TR key={l.id}>
              <TD className="text-ink-subtle">{i + 1}</TD>
              <TD>
                <p className="font-medium">{l.product_id ? <Link className="hover:text-brand-600" href={`/products/${l.product_id}`}>{l.name}</Link> : l.name}</p>
                {l.description && <p className="max-w-md whitespace-pre-line text-xs text-ink-muted">{l.description}</p>}
                <p className="text-xs text-ink-subtle">{[l.sku, l.hsn_sac && `HSN/SAC ${l.hsn_sac}`].filter(Boolean).join(" · ")}</p>
              </TD>
              <TD className="tabular text-right">{formatQty(l.quantity)} {l.unit}</TD>
              <TD className="tabular hidden text-right sm:table-cell">{formatINR(l.list_price)}</TD>
              <TD className="tabular hidden text-right md:table-cell">{disc > 0.004 ? `−${formatINR(disc)}` : "—"}</TD>
              <TD className="tabular hidden text-right md:table-cell">{formatPercent(l.tax_rate, 2)}</TD>
              <TD className="tabular text-right">{formatINR(l.taxable_amount)}</TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
  const row = (label: string, value: string, cls = "") => <div className={`flex justify-between gap-4 ${cls}`}><span className="text-ink-muted">{label}</span><span className="tabular">{value}</span></div>;

  return (
    <>
      {sp.saved && <Alert tone="success" className="mb-6">Quotation saved.</Alert>}
      <PageHeader
        title={`${q.number}`}
        description={`${q.title} · ${c?.company_name || c?.name || ""}`}
        actions={<QuotationActions id={q.id} status={q.status} canEdit={canEdit} canCreate={can(membership.role, "quotations.create")} approvalPending={q.approval_state === "pending"} />}
      />
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm text-ink-muted">
        <QuotationStatusBadge status={q.status} />
        <span>Version {q.version}</span>
        {q.status === "rejected" && q.rejection_reason && <span>Reason: {q.rejection_reason}</span>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="grid min-w-0 gap-6">
          <Card>
            <CardHeader><CardTitle>Items</CardTitle></CardHeader>
            {itemTable(included)}
            {optional.length > 0 && (<><p className="border-t border-line px-4 pt-4 text-sm font-medium">Optional items (not included in the total)</p>{itemTable(optional)}</>)}
            <CardContent className="grid justify-end">
              <div className="grid w-full max-w-sm gap-1.5 text-sm">
                {row("Items at list price", formatINR(Number(q.subtotal)))}
                {Number(q.discount_total) > 0 && row("Discounts", `−${formatINR(q.discount_total)}`)}
                {(charges.data ?? []).map((ch) => row(ch.label, formatINR(ch.amount)))}
                {row("Taxable value", formatINR(q.taxable_total), "font-medium text-ink")}
                {q.is_inter_state ? row("IGST", formatINR(q.igst_total)) : (<>{row("CGST", formatINR(q.cgst_total))}{row("SGST", formatINR(q.sgst_total))}</>)}
                {Number(q.round_off) !== 0 && row("Round off", formatINR(q.round_off))}
                <div className="mt-1 flex justify-between border-t border-line pt-2 text-base font-semibold text-navy-900"><span>Grand total</span><span className="tabular">{formatINR(q.grand_total)}</span></div>
              </div>
            </CardContent>
          </Card>

          {(q.terms || q.payment_terms || q.notes) && (
            <Card>
              <CardHeader><CardTitle>Terms</CardTitle></CardHeader>
              <CardContent className="grid gap-4 text-sm">
                {q.notes && <div><p className="font-medium">Note to customer</p><p className="whitespace-pre-line text-ink-muted">{q.notes}</p></div>}
                {q.payment_terms && <div><p className="font-medium">Payment terms</p><p className="whitespace-pre-line text-ink-muted">{q.payment_terms}</p></div>}
                {q.terms && <div><p className="font-medium">Terms and conditions</p><p className="whitespace-pre-line text-ink-muted">{q.terms}</p></div>}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>Activity</CardTitle></CardHeader>
            <CardContent>
              <Timeline items={(activity.data ?? []).map((a) => ({
                id: a.id, at: a.created_at, title: activityLabel("quotation", a.action),
                detail: (a.metadata as { reason?: string } | null)?.reason ?? null,
                actor: a.actor_id ? names.get(a.actor_id) ?? null : a.actor_type === "customer" ? "Customer" : null,
              }))} />
            </CardContent>
          </Card>
        </div>

        <aside className="grid content-start gap-6">
          <Card>
            <CardHeader><CardTitle>Details</CardTitle></CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {c && <div><p className="text-ink-muted">Customer</p><Link href={`/customers/${c.id}`} className="font-medium hover:text-brand-600">{c.company_name || c.name}</Link><p className="text-xs text-ink-muted">{[c.phone, c.email].filter(Boolean).join(" · ")}</p>{c.gstin && <p className="font-mono text-xs">{c.gstin}</p>}</div>}
              {row("Date", formatDate(q.quote_date))}
              {row("Valid until", formatDate(q.valid_until))}
              {row("Place of supply", stateName(q.place_of_supply_state) ?? "—")}
              {row("Owner", names.get(q.owner_id) ?? "Former member")}
              {q.sent_at && row("Sent", formatDateTime(q.sent_at))}
              {q.accepted_at && row("Accepted", formatDateTime(q.accepted_at))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Profit (internal)</CardTitle></CardHeader>
            <CardContent className="grid gap-1.5 text-sm">
              {row("Cost", formatINR(q.cost_total))}
              {row("Gross profit", formatINR(q.gross_profit))}
              {row("Margin", q.margin_percent === null ? "—" : formatPercent(q.margin_percent))}
              {row("Total discount", formatPercent(q.effective_discount_percent))}
            </CardContent>
          </Card>
          {q.internal_notes && <Card><CardHeader><CardTitle>Internal notes</CardTitle></CardHeader><CardContent className="whitespace-pre-line text-sm text-ink-muted">{q.internal_notes}</CardContent></Card>}
          <Card>
            <CardHeader><CardTitle>Version history</CardTitle></CardHeader>
            <CardContent className="grid gap-2 text-sm">
              <p><span className="font-medium">Version {q.version}</span> <span className="text-ink-muted">(current)</span></p>
              {(versions.data ?? []).map((v) => (
                <div key={v.id} className="flex justify-between gap-2">
                  <a className="text-brand-600 hover:underline" href={`/quotations/${q.id}/pdf?version=${v.version}`} target="_blank" rel="noopener">Version {v.version}</a>
                  <span className="text-right text-xs text-ink-muted">{v.reason}<br />{formatDateTime(v.created_at)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}
