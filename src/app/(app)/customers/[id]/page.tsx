import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FilePlus2, Pencil } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { QuotationStatusBadge } from "@/components/feedback/status-badge";
import { Timeline } from "@/components/feedback/timeline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { activityLabel } from "@/lib/activity-labels";
import { formatDate, tomorrowAt } from "@/lib/dates";
import { NewFollowUp } from "@/features/follow-ups/follow-up-ui";
import { stateName } from "@/lib/india";
import { D, formatINR, sum } from "@/lib/money";
import { PAYMENT_MODE_LABELS } from "@/lib/status";
import { cn } from "@/lib/utils";
import { formatAddress, type Address } from "@/lib/validation/customer";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { setCustomerArchived } from "@/server/actions/customers";
import { listActiveMembers } from "@/server/services/members";

export const metadata: Metadata = { title: "Customer" };

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "quotations", label: "Quotations" },
  { key: "payments", label: "Payments" },
  { key: "activity", label: "Activity" },
] as const;

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ id }, { tab: rawTab }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const tab = TABS.some((t) => t.key === rawTab) ? rawTab! : "overview";
  const { membership } = await requireOrg();
  const supabase = await createClient();
  const org = membership.organizationId;

  const { data: c } = await supabase.from("customers").select("*").eq("id", id).eq("organization_id", org).maybeSingle();
  if (!c) notFound();

  const [{ data: quotations }, { data: payments }, { data: activity }, { data: followUps }, members] = await Promise.all([
    supabase.from("quotations").select("id, number, title, status, quote_date, valid_until, grand_total").eq("organization_id", org).eq("customer_id", id).is("deleted_at", null).order("quote_date", { ascending: false }).limit(100),
    supabase.from("payments").select("id, amount, paid_at, mode, reference, status, receipt_number, quotation_id").eq("organization_id", org).eq("customer_id", id).order("paid_at", { ascending: false }).limit(100),
    supabase.from("activity_logs").select("id, entity_type, action, created_at, actor_id, metadata").eq("organization_id", org).eq("entity_type", "customer").eq("entity_id", id).order("created_at", { ascending: false }).limit(50),
    supabase.from("follow_ups").select("id, type, due_at, notes, status, completed_at, outcome").eq("organization_id", org).eq("customer_id", id).order("due_at", { ascending: false }).limit(50),
    listActiveMembers(org),
  ]);
  const names = new Map(members.map((m) => [m.id, m.name]));

  const won = (quotations ?? []).filter((q) => q.status === "accepted");
  const acceptedValue = sum(won.map((q) => q.grand_total));
  const received = sum((payments ?? []).filter((p) => p.status === "captured").map((p) => p.amount));
  const outstanding = D(acceptedValue).minus(received);

  const timeline = [
    ...(activity ?? []).map((a) => ({ id: `a-${a.id}`, at: a.created_at, title: activityLabel(a.entity_type, a.action), actor: a.actor_id ? names.get(a.actor_id) ?? null : null })),
    ...(quotations ?? []).map((q) => ({ id: `q-${q.id}`, at: `${q.quote_date}T00:00:00`, title: `Quotation ${q.number}: ${q.title}`, detail: formatINR(q.grand_total) })),
    ...(payments ?? []).filter((p) => p.status === "captured").map((p) => ({ id: `p-${p.id}`, at: p.paid_at, title: `Payment received: ${formatINR(p.amount)}`, detail: PAYMENT_MODE_LABELS[p.mode] })),
    ...(followUps ?? []).map((f) => ({ id: `f-${f.id}`, at: f.completed_at ?? f.due_at, title: f.status === "done" ? `Follow-up done (${f.type.replace("_", " ")})` : `Follow-up ${f.status === "cancelled" ? "cancelled" : "due"} (${f.type.replace("_", " ")})`, detail: f.outcome ?? f.notes })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const billing = c.billing_address as Partial<Address>;
  const shipping = c.shipping_address as Partial<Address>;

  return (
    <>
      <PageHeader
        title={c.company_name || c.name}
        description={[c.company_name ? c.name : null, c.type === "business" ? "Business" : "Individual"].filter(Boolean).join(" · ")}
        actions={
          <>
            {!c.deleted_at && <NewFollowUp customerId={c.id} defaultDue={tomorrowAt()} />}
            {!c.deleted_at && c.status === "active" && <Button asChild size="sm"><Link href={`/quotations/new?customer=${c.id}`}><FilePlus2 className="size-4" /> New quotation</Link></Button>}
            <ConfirmAction
              action={setCustomerArchived as never}
              fields={{ id: c.id, archived: c.deleted_at ? "false" : "true" }}
              label={c.deleted_at ? "Restore" : "Archive"}
              title={c.deleted_at ? "Restore this customer?" : "Archive this customer?"}
              description={c.deleted_at ? "They will appear in lists again." : "They will be hidden from lists and pickers. Their quotations and payments are kept."}
              confirmLabel={c.deleted_at ? "Restore" : "Archive"}
              confirmVariant={c.deleted_at ? "primary" : "danger"}
            />
            <Button asChild variant="secondary" size="sm"><Link href={`/customers/${c.id}/edit`}><Pencil /> Edit</Link></Button>
          </>
        }
      />
      {c.deleted_at && <Badge tone="danger" className="-mt-4 mb-4">Archived</Badge>}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {[
          { label: "Quotations", value: String(quotations?.length ?? 0) },
          { label: "Accepted value", value: formatINR(acceptedValue) },
          { label: "Outstanding", value: formatINR(outstanding.isNegative() ? 0 : outstanding) },
        ].map((s) => (
          <Card key={s.label}><CardContent><p className="text-sm text-ink-muted">{s.label}</p><p className="tabular mt-1 text-xl font-semibold text-navy-900">{s.value}</p></CardContent></Card>
        ))}
      </div>

      <nav className="mb-4 flex gap-1 border-b border-line" aria-label="Customer sections">
        {TABS.map((t) => (
          <Link key={t.key} href={`/customers/${c.id}${t.key === "overview" ? "" : `?tab=${t.key}`}`} aria-current={tab === t.key ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm", tab === t.key ? "border-brand-600 font-medium text-ink" : "border-transparent text-ink-muted hover:text-ink")}>
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Contact</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-sm">
                <dt className="text-ink-muted">Email</dt><dd>{c.email ?? "—"}</dd>
                <dt className="text-ink-muted">Phone</dt><dd>{c.phone ?? "—"}</dd>
                <dt className="text-ink-muted">GSTIN</dt><dd className="font-mono">{c.gstin ?? "—"}</dd>
                <dt className="text-ink-muted">Assigned to</dt><dd>{c.assigned_to ? names.get(c.assigned_to) ?? "Former member" : "Unassigned"}</dd>
                <dt className="text-ink-muted">Status</dt><dd className="capitalize">{c.status}</dd>
                <dt className="text-ink-muted">Customer since</dt><dd>{formatDate(c.created_at)}</dd>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Addresses</CardTitle></CardHeader>
            <CardContent className="grid gap-4 text-sm">
              <div><p className="text-ink-muted">Billing</p><p>{formatAddress(billing, stateName) || "—"}</p></div>
              <div><p className="text-ink-muted">Shipping / site</p><p>{formatAddress(shipping, stateName) || "—"}</p></div>
            </CardContent>
          </Card>
          {c.notes && (
            <Card className="lg:col-span-2"><CardHeader><CardTitle>Notes</CardTitle></CardHeader><CardContent><p className="whitespace-pre-wrap text-sm">{c.notes}</p></CardContent></Card>
          )}
        </div>
      )}

      {tab === "quotations" && (
        <Card>
          {(quotations ?? []).length === 0 ? <p className="p-6 text-center text-sm text-ink-muted">No quotations for this customer yet.</p> : (
            <Table>
              <THead><TR><TH>Number</TH><TH>Title</TH><TH>Date</TH><TH>Status</TH><TH className="text-right">Total</TH></TR></THead>
              <TBody>
                {quotations!.map((q) => (
                  <TR key={q.id}>
                    <TD><Link href={`/quotations/${q.id}`} className="font-medium text-brand-600 hover:underline">{q.number}</Link></TD>
                    <TD>{q.title}</TD><TD>{formatDate(q.quote_date)}</TD><TD><QuotationStatusBadge status={q.status} /></TD>
                    <TD className="tabular text-right">{formatINR(q.grand_total)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      )}

      {tab === "payments" && (
        <Card>
          {(payments ?? []).length === 0 ? <p className="p-6 text-center text-sm text-ink-muted">No payments recorded yet.</p> : (
            <Table>
              <THead><TR><TH>Date</TH><TH>Receipt</TH><TH>Mode</TH><TH>Reference</TH><TH className="text-right">Amount</TH></TR></THead>
              <TBody>
                {payments!.map((p) => (
                  <TR key={p.id}>
                    <TD>{formatDate(p.paid_at)}</TD><TD>{p.receipt_number ?? "—"}</TD><TD>{PAYMENT_MODE_LABELS[p.mode] ?? p.mode}</TD><TD>{p.reference ?? "—"}</TD>
                    <TD className={cn("tabular text-right", p.status !== "captured" && "text-ink-subtle line-through")}>{formatINR(p.amount)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      )}

      {tab === "activity" && <Card><CardContent><Timeline items={timeline} /></CardContent></Card>}
    </>
  );
}
