import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { QuotationStatusBadge } from "@/components/feedback/status-badge";
import { Timeline } from "@/components/feedback/timeline";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ApprovalButtons } from "@/features/approvals/decision";
import { CompleteFollowUp, NewFollowUp } from "@/features/follow-ups/follow-up-ui";
import { QuotationActions } from "@/features/quotations/actions-bar";
import { activityLabel } from "@/lib/activity-labels";
import { formatDate, formatDateTime, nowIso, todayLocal, tomorrowAt } from "@/lib/dates";
import { stateName } from "@/lib/india";
import { D, formatINR, formatPercent, formatQty, sum } from "@/lib/money";
import { PAYMENT_MODE_LABELS } from "@/lib/validation/payment";
import { can, ROLE_LABELS, type OrgRole } from "@/lib/permissions";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { isEmailConfigured } from "@/server/integrations/email";
import { isRazorpayConfigured } from "@/server/integrations/razorpay";
import { PaymentLinkButton, RecordPayment, VoidPayment } from "@/features/payments/payment-ui";
import { listActiveMembers } from "@/server/services/members";
import { canSendWhatsApp, latestWhatsAppMessage } from "@/server/services/whatsapp";

export const metadata: Metadata = { title: "Quotation" };

const WHATSAPP_KIND: Record<string, string> = { quotation: "quotation", reminder: "reminder", payment: "payment link" };
const WHATSAPP_STATUS: Record<string, string> = { accepted: "sent", sent: "sent", delivered: "delivered", read: "read by the customer", failed: "failed" };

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
  const [approvals, history, links, responses, followUps, rulesCount, payments, whatsappReady, lastWhatsApp] = await Promise.all([
    supabase.from("approval_requests").select("id, level, approver_role, status, rule_snapshot, decided_by, decided_at, comment, quotation_version").eq("organization_id", org).eq("quotation_id", id).order("quotation_version", { ascending: false }).order("level"),
    supabase.from("approval_history").select("id, action, actor_id, comment, created_at").eq("organization_id", org).eq("quotation_id", id).order("created_at", { ascending: false }).limit(30),
    supabase.from("customer_portal_tokens").select("id, created_at, expires_at, revoked_at, view_count, last_viewed_at").eq("organization_id", org).eq("quotation_id", id).is("revoked_at", null).gt("expires_at", nowIso()),
    supabase.from("portal_responses").select("id, action, message, signer_name, created_at").eq("organization_id", org).eq("quotation_id", id).in("action", ["comment", "change_request", "accepted", "rejected"]).order("created_at", { ascending: false }),
    supabase.from("follow_ups").select("id, type, due_at, notes, status, assigned_to, outcome").eq("organization_id", org).eq("quotation_id", id).order("due_at", { ascending: false }),
    supabase.from("approval_rules").select("id", { count: "exact", head: true }).eq("organization_id", org).eq("is_active", true),
    supabase.from("payments").select("id, amount, paid_at, mode, reference, status, receipt_number, is_advance, razorpay_payment_link_url, void_reason").eq("organization_id", org).eq("quotation_id", id).order("created_at", { ascending: false }),
    canSendWhatsApp(org),
    latestWhatsAppMessage(org, id),
  ]);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const c = q.customer as { id: string; name: string; company_name: string | null; email: string | null; phone: string | null; gstin: string | null } | null;
  const canEdit = q.owner_id === user.id || can(membership.role, "quotations.view_all");
  const RANK: Record<string, number> = { owner: 4, admin: 3, manager: 2, sales_executive: 1 };
  const requests = (approvals.data ?? []).filter((r) => r.quotation_version === q.version);
  const minPending = Math.min(99, ...requests.filter((r) => r.status === "pending").map((r) => r.level));
  const canApprove = (r: { approver_role: string; level: number; rule_snapshot: unknown }) =>
    can(membership.role, "quotations.approve") && RANK[membership.role] >= RANK[r.approver_role] && !(q.owner_id === user.id && membership.role !== "owner") &&
    ((r.rule_snapshot as { mode?: string }).mode === "parallel" || r.level === minPending);
  const link = (links.data ?? [])[0];
  const tomorrow = tomorrowAt();
  const pays = payments.data ?? [];
  const paid = sum(pays.filter((p) => p.status === "captured").map((p) => p.amount));
  const balance = D(q.grand_total).minus(paid);
  const openLinks = sum(pays.filter((p) => p.status === "pending").map((p) => p.amount));
  const payable = ["approved", "sent", "viewed", "accepted"].includes(q.status);
  const canPay = can(membership.role, "payments.manage");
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
        actions={<QuotationActions id={q.id} status={q.status} canEdit={canEdit} canCreate={can(membership.role, "quotations.create")} approvalPending={q.approval_state === "pending"} hasRules={(rulesCount.count ?? 0) > 0} hasEmail={Boolean(c?.email)} emailReady={isEmailConfigured()} hasLink={Boolean(link)} hasPhone={Boolean(c?.phone)} whatsappReady={whatsappReady} />}
      />
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm text-ink-muted">
        <QuotationStatusBadge status={q.status} />
        <span>Version {q.version}</span>
        {q.status === "rejected" && q.rejection_reason && <span>Reason: {q.rejection_reason}</span>}
        {q.approval_state === "pending" && <span className="text-amber-700">Waiting for approval</span>}
        {q.approval_state === "rejected" && q.status === "draft" && <span className="text-red-700">Approval rejected: edit and submit again</span>}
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

          {(responses.data ?? []).length > 0 && (
            <Card>
              <CardHeader><CardTitle>Customer responses</CardTitle></CardHeader>
              <CardContent className="grid gap-3 text-sm">
                {responses.data!.map((r) => (
                  <div key={r.id} className="rounded-lg bg-canvas p-3">
                    <p className="text-xs text-ink-muted">{{ comment: "Question", change_request: "Change request", accepted: `Accepted by ${r.signer_name ?? "customer"}`, rejected: "Declined" }[r.action as string]} · {formatDateTime(r.created_at)}</p>
                    {r.message && <p className="whitespace-pre-line">{r.message}</p>}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {(requests.length > 0 || (history.data ?? []).length > 0) && (
            <Card>
              <CardHeader><CardTitle>Approvals</CardTitle></CardHeader>
              <CardContent className="grid gap-3 text-sm">
                {requests.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
                    <div>
                      <p className="font-medium">{(r.rule_snapshot as { name?: string }).name}</p>
                      <p className="text-xs text-ink-muted">Level {r.level} · {ROLE_LABELS[r.approver_role as OrgRole]} or above · {r.status === "pending" ? "pending" : `${r.status}${r.decided_by ? ` by ${names.get(r.decided_by) ?? "former member"}` : ""}`}{r.comment ? `: ${r.comment}` : ""}</p>
                    </div>
                    {r.status === "pending" && canApprove(r) && <ApprovalButtons requestId={r.id} number={q.number} />}
                  </div>
                ))}
                {(history.data ?? []).length > 0 && (
                  <details className="text-xs text-ink-muted">
                    <summary className="cursor-pointer">Approval history</summary>
                    <ul className="mt-2 grid gap-1">
                      {history.data!.map((h) => <li key={h.id}>{formatDateTime(h.created_at)} · {h.action}{h.actor_id ? ` · ${names.get(h.actor_id) ?? "former member"}` : ""}{h.comment ? ` · ${h.comment}` : ""}</li>)}
                    </ul>
                  </details>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Follow-ups</CardTitle>
              <NewFollowUp quotationId={q.id} defaultDue={tomorrow} members={can(membership.role, "customers.view_all") ? members.map((m) => ({ id: m.id, label: m.name })) : undefined} />
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {(followUps.data ?? []).length === 0 ? <p className="text-ink-muted">No follow-ups yet.</p> : followUps.data!.map((f) => (
                <div key={f.id} className="flex items-center justify-between gap-2">
                  <div>
                    <p className={f.status === "pending" && f.due_at < nowIso() ? "text-red-700" : ""}>{formatDateTime(f.due_at)} · {f.type.replace("_", " ")} · {names.get(f.assigned_to) ?? "former member"}</p>
                    <p className="text-xs text-ink-muted">{f.status === "pending" ? f.notes : `${f.status}${f.outcome ? `: ${f.outcome}` : ""}`}</p>
                  </div>
                  {f.status === "pending" && <CompleteFollowUp id={f.id} />}
                </div>
              ))}
            </CardContent>
          </Card>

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
              {lastWhatsApp && <p className="text-xs text-ink-muted">WhatsApp {WHATSAPP_KIND[lastWhatsApp.template] ?? "message"} {WHATSAPP_STATUS[lastWhatsApp.status] ?? lastWhatsApp.status} · {formatDateTime(lastWhatsApp.updated_at)}{lastWhatsApp.status === "failed" && lastWhatsApp.error ? ` (${lastWhatsApp.error})` : ""}</p>}
              {link ? <p className="text-xs text-ink-muted">Customer link active · opened {link.view_count} time{link.view_count === 1 ? "" : "s"}{link.last_viewed_at ? `, last ${formatDateTime(link.last_viewed_at)}` : ""}</p> : (q.status === "sent" || q.status === "viewed") && <p className="text-xs text-ink-muted">No active customer link. Use “Send again” to create one.</p>}
            </CardContent>
          </Card>
          {(payable || pays.length > 0) && (
            <Card>
              <CardHeader><CardTitle>Payments</CardTitle></CardHeader>
              <CardContent className="grid gap-3 text-sm">
                <div className="grid gap-1.5">
                  {row("Total", formatINR(q.grand_total))}
                  {row("Received", formatINR(paid.toFixed(2)))}
                  {openLinks.gt(0) && row("Open payment links", formatINR(openLinks.toFixed(2)))}
                  <div className="flex justify-between gap-4 font-semibold text-navy-900"><span>Balance due</span><span className="tabular">{formatINR(balance.toFixed(2))}</span></div>
                </div>
                {canPay && payable && balance.gt(0) && (
                  <div className="flex flex-wrap gap-2">
                    <RecordPayment quotationId={q.id} balance={balance.toFixed(2)} today={todayLocal()} />
                    {isRazorpayConfigured() && balance.minus(openLinks).gt(0) && <PaymentLinkButton quotationId={q.id} balance={balance.minus(openLinks).toFixed(2)} whatsappReady={whatsappReady} hasPhone={Boolean(c?.phone)} />}
                  </div>
                )}
                {pays.length > 0 && (
                  <ul className="grid gap-2 border-t border-line pt-3">
                    {pays.map((p) => (
                      <li key={p.id} className="flex items-start justify-between gap-2">
                        <div className={p.status === "void" || p.status === "failed" ? "text-ink-subtle line-through" : ""}>
                          <p className="tabular font-medium">{formatINR(p.amount)} <span className="font-normal text-ink-muted">· {PAYMENT_MODE_LABELS[p.mode] ?? p.mode}</span></p>
                          <p className="text-xs text-ink-muted">
                            {p.status === "pending" ? "Link sent, not paid yet" : p.status === "failed" ? `Link ${p.void_reason ?? "closed"}` : `${formatDate(p.paid_at)} · ${p.receipt_number ?? ""}${p.is_advance ? " · advance" : ""}`}
                            {p.reference ? ` · ${p.reference}` : ""}{p.status === "void" && p.void_reason ? ` · void: ${p.void_reason}` : ""}
                          </p>
                          {p.status === "pending" && p.razorpay_payment_link_url && <a href={p.razorpay_payment_link_url} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-600 hover:underline">{p.razorpay_payment_link_url}</a>}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {p.receipt_number && (p.status === "captured" || p.status === "void") && <a href={`/payments/${p.id}/receipt`} target="_blank" rel="noopener" className="text-xs text-brand-600 hover:underline">Receipt</a>}
                          {canPay && (p.status === "pending" || (p.status === "captured" && p.mode !== "razorpay")) && <VoidPayment id={p.id} pending={p.status === "pending"} />}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}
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
