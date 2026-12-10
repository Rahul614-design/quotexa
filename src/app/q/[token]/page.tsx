import type { Metadata } from "next";
import { Download } from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { QuotationStatusBadge } from "@/components/feedback/status-badge";
import { Card, CardContent } from "@/components/ui/card";
import { PortalActions, RecordView } from "@/features/portal/portal-actions";
import { formatDate, formatDateTime, localDate } from "@/lib/dates";
import { stateName } from "@/lib/india";
import { amountInWordsINR, D, formatINR, formatQty } from "@/lib/money";
import { createAdminClient } from "@/server/db/admin";
import { loadQuotationPdfData } from "@/server/pdf/quotation-data";
import { lookupPortalToken } from "@/server/services/portal";

export const metadata: Metadata = { title: "Quotation", robots: { index: false, follow: false } };

function Invalid() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <Logo />
      <h1 className="text-xl font-semibold text-navy-900">This link is no longer valid</h1>
      <p className="text-sm text-ink-muted">The quotation may have been updated or the link turned off. Please ask the business that sent it for a new link.</p>
    </main>
  );
}

/** Public quotation page for customers. The token is the only key; nothing internal is shown. */
export default async function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await lookupPortalToken(token);
  if (!t) return <Invalid />;
  const admin = createAdminClient();
  const [d, { data: responses }] = await Promise.all([
    loadQuotationPdfData(admin, t.organization_id, t.quotation_id),
    admin.from("portal_responses").select("id, action, message, signer_name, created_at").eq("organization_id", t.organization_id).eq("quotation_id", t.quotation_id).in("action", ["comment", "change_request", "accepted", "rejected"]).order("created_at"),
  ]);
  if (!d) return <Invalid />;
  const q = d.q;
  const status = q.status ?? "sent";
  const expired = (q.valid_until ?? "") < localDate(new Date());
  const canDecide = (status === "sent" || status === "viewed") && !expired;
  const included = d.lines.filter((l) => !l.is_optional);
  const optional = d.lines.filter((l) => l.is_optional);
  const row = (label: string, v: string | null, cls = "") => <div className={`flex justify-between gap-4 ${cls}`}><span className="text-ink-muted">{label}</span><span className="tabular">{formatINR(v)}</span></div>;
  const lineList = (rows: typeof included) => (
    <ul className="divide-y divide-line">
      {rows.map((l, i) => {
        const disc = D(l.list_price).times(D(l.quantity)).minus(D(l.taxable_amount));
        return (
          <li key={i} className="flex justify-between gap-4 py-3 text-sm">
            <div className="min-w-0">
              <p className="font-medium text-ink">{l.name}</p>
              {l.description && <p className="whitespace-pre-line text-xs text-ink-muted">{l.description}</p>}
              <p className="text-xs text-ink-muted">{formatQty(l.quantity)} {l.unit} × {formatINR(l.list_price)}{disc.gt(0.004) ? ` · discount ${formatINR(disc.toString())}` : ""} · GST {Number(l.tax_rate)}%</p>
            </div>
            <p className="tabular shrink-0 font-medium">{formatINR(l.taxable_amount)}</p>
          </li>
        );
      })}
    </ul>
  );

  return (
    <main className="min-h-dvh bg-canvas">
      <RecordView token={token} />
      <div className="mx-auto grid max-w-3xl gap-6 px-4 py-8 sm:py-12">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- inline data URI logo */}
            {d.org.logo && <img src={d.org.logo} alt="" className="h-10 w-auto max-w-32 object-contain" />}
            <div>
              <p className="font-semibold text-navy-900">{d.org.legal_name || d.org.name}</p>
              <p className="text-xs text-ink-muted">{[d.org.phone, d.org.email].filter(Boolean).join(" · ")}</p>
            </div>
          </div>
          <a href={`/q/${token}/pdf`} className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-3 text-sm font-medium text-ink hover:bg-canvas"><Download className="size-4" /> Download PDF</a>
        </header>

        <Card>
          <CardContent className="grid gap-4 pt-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-ink-muted">Quotation {q.number}</p>
                <h1 className="text-xl font-semibold text-navy-900">{q.title}</h1>
                <p className="text-sm text-ink-muted">For {d.customer.company_name || d.customer.name} · {formatDate(q.quote_date)} · valid until {formatDate(q.valid_until)}</p>
              </div>
              <QuotationStatusBadge status={expired && (status === "sent" || status === "viewed") ? "expired" : status} />
            </div>
            <div className="rounded-lg bg-brand-50 p-4">
              <p className="text-sm text-ink-muted">Total payable</p>
              <p className="tabular text-3xl font-semibold text-navy-900">{formatINR(q.grand_total)}</p>
              <p className="text-xs text-ink-muted">{amountInWordsINR(q.grand_total)} · including GST</p>
            </div>
            {status === "accepted" && <p className="text-sm font-medium text-emerald-700">You accepted this quotation{q.accepted_at ? ` on ${formatDate(q.accepted_at)}` : ""}. Thank you!</p>}
            {status === "rejected" && <p className="text-sm text-ink-muted">You declined this quotation.</p>}
            {expired && (status === "sent" || status === "viewed") && <p className="text-sm text-amber-700">This quotation has passed its validity date. Ask for an updated one using the button below.</p>}
            {status !== "accepted" && status !== "rejected" && <PortalActions token={token} canDecide={canDecide} />}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <h2 className="mb-1 font-semibold">Items</h2>
            {lineList(included)}
            <div className="mt-3 grid gap-1.5 border-t border-line pt-3 text-sm">
              {row("Items at list price", q.subtotal)}
              {D(q.discount_total).gt(0) && <div className="flex justify-between"><span className="text-ink-muted">Discount</span><span className="tabular">−{formatINR(q.discount_total)}</span></div>}
              {d.charges.map((c, i) => <div key={i}>{row(c.label, c.amount)}</div>)}
              {row("Taxable value", q.taxable_total, "font-medium text-ink")}
              {d.isInterState ? row("IGST", q.igst_total) : (<>{row("CGST", q.cgst_total)}{row("SGST", q.sgst_total)}</>)}
              {!D(q.round_off).isZero() && row("Round off", q.round_off)}
              <div className="flex justify-between border-t border-line pt-2 text-base font-semibold text-navy-900"><span>Grand total</span><span className="tabular">{formatINR(q.grand_total)}</span></div>
            </div>
            {optional.length > 0 && (<div className="mt-6"><h3 className="text-sm font-semibold">Optional items (not included)</h3>{lineList(optional)}</div>)}
          </CardContent>
        </Card>

        {(q.notes || q.payment_terms || q.terms) && (
          <Card>
            <CardContent className="grid gap-4 pt-6 text-sm">
              {q.notes && <div><h2 className="font-semibold">Note</h2><p className="whitespace-pre-line text-ink-muted">{q.notes}</p></div>}
              {q.payment_terms && <div><h2 className="font-semibold">Payment terms</h2><p className="whitespace-pre-line text-ink-muted">{q.payment_terms}</p></div>}
              {q.terms && <div><h2 className="font-semibold">Terms and conditions</h2><p className="whitespace-pre-line text-ink-muted">{q.terms}</p></div>}
            </CardContent>
          </Card>
        )}

        {(responses ?? []).length > 0 && (
          <Card>
            <CardContent className="grid gap-3 pt-6 text-sm">
              <h2 className="font-semibold">Your messages</h2>
              {responses!.map((r) => (
                <div key={r.id} className="rounded-lg bg-canvas p-3">
                  <p className="text-xs text-ink-muted">{{ comment: "Question", change_request: "Change request", accepted: `Accepted by ${r.signer_name ?? ""}`, rejected: "Declined" }[r.action as string]} · {formatDateTime(r.created_at)}</p>
                  {r.message && <p className="whitespace-pre-line">{r.message}</p>}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <footer className="text-center text-xs text-ink-subtle">
          {d.org.gstin && <p>GSTIN {d.org.gstin}{d.placeOfSupply ? ` · Place of supply ${stateName(d.placeOfSupply)}` : ""}</p>}
          <p className="mt-1">Sent with Quotexa</p>
        </footer>
      </div>
    </main>
  );
}
