import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDateTime } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { SUBSCRIPTION_STATUS_LABELS } from "@/lib/plans";
import { requirePlatformAdmin } from "@/server/auth/platform-admin";
import { createAdminClient } from "@/server/db/admin";
import { isEmailConfigured } from "@/server/integrations/email";
import { isRazorpayConfigured } from "@/server/integrations/razorpay";
import { isWhatsAppConfigured } from "@/server/integrations/whatsapp";

export const metadata = { title: "Overview" };

/** Platform overview and system health. Each admin page checks access itself (layouts can be skipped on navigation). */
export default async function AdminHome() {
  await requirePlatformAdmin();
  const admin = createAdminClient();
  const [{ data: stats, error }, { data: events }, db] = await Promise.all([
    admin.rpc("platform_stats"),
    admin.from("webhook_events").select("id, provider, event_type, processed_at, error, created_at").order("created_at", { ascending: false }).limit(10),
    admin.from("subscription_plans").select("id", { count: "exact", head: true }),
  ]);
  if (error) throw new Error(`Could not load platform stats: ${error.message}`);
  const s = stats as Record<string, number | Record<string, number> | { name: string; count: number }[]>;
  const tile = (label: string, value: string, hint?: string) => (
    <Card key={label}><CardContent className="pt-5"><p className="text-sm text-ink-muted">{label}</p><p className="tabular mt-1 text-2xl font-semibold text-navy-900">{value}</p>{hint && <p className="mt-1 text-xs text-ink-subtle">{hint}</p>}</CardContent></Card>
  );
  const checks = [
    { name: "Database", ok: !db.error, detail: db.error ? db.error.message : "Connected" },
    { name: "Email (Resend)", ok: isEmailConfigured(), detail: isEmailConfigured() ? "RESEND_API_KEY set" : "RESEND_API_KEY missing: invitations and reminders can't be emailed" },
    { name: "Razorpay", ok: isRazorpayConfigured(), detail: isRazorpayConfigured() ? "Keys and webhook secret set" : "Not set up: payment links and paid plans are off" },
    { name: "WhatsApp", ok: isWhatsAppConfigured() && Boolean(process.env.WHATSAPP_APP_SECRET), detail: !isWhatsAppConfigured() ? "Not set up: users share quotes with their own WhatsApp instead" : process.env.WHATSAPP_APP_SECRET ? "Number, token and webhook secret set" : "WHATSAPP_APP_SECRET missing: delivery updates and replies are ignored" },
    { name: "Daily job", ok: Boolean(process.env.CRON_SECRET), detail: process.env.CRON_SECRET ? "CRON_SECRET set" : "CRON_SECRET missing: quotations and trials won't expire automatically" },
    { name: "Webhooks (7 days)", ok: Number(s.webhook_errors_7d) === 0, detail: `${s.webhooks_7d} received, ${s.webhook_errors_7d} failed` },
  ];
  const byStatus = s.by_status as Record<string, number>;
  return (
    <>
      <PageHeader title="Platform overview" description="Every business on Quotexa, at a glance." />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tile("Organizations", String(s.organizations), `${s.organizations_30d} new in 30 days · ${s.suspended} suspended`)}
        {tile("Users", String(s.users), `${s.users_30d} new in 30 days`)}
        {tile("Quotations", String(s.quotations), `${s.quotations_30d} in 30 days`)}
        {tile("Monthly recurring revenue", formatINR(s.mrr as number), "Active and payment-due paid plans, yearly ÷ 12")}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>System health</CardTitle></CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {checks.map((c) => <div key={c.name} className="flex items-start justify-between gap-3"><div><p className="font-medium">{c.name}</p><p className="text-xs text-ink-muted">{c.detail}</p></div><Badge tone={c.ok ? "success" : "warning"}>{c.ok ? "OK" : "Check"}</Badge></div>)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Subscriptions</CardTitle></CardHeader>
          <CardContent className="grid gap-4 text-sm">
            <div className="flex flex-wrap gap-2">{Object.entries(byStatus).map(([k, v]) => <Badge key={k} tone="neutral">{SUBSCRIPTION_STATUS_LABELS[k] ?? k}: {v}</Badge>)}</div>
            <div className="grid gap-1">{(s.by_plan as { name: string; count: number }[]).map((p) => <div key={p.name} className="flex justify-between"><span>{p.name}</span><span className="tabular">{p.count} live</span></div>)}</div>
            <p className="text-xs text-ink-muted">Payments recorded by all businesses in 30 days: {formatINR(s.payments_value_30d as number)}</p>
            <Link href="/admin/organizations" className="text-brand-600 hover:underline">See organizations</Link>
          </CardContent>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader><CardTitle>Recent webhooks</CardTitle></CardHeader>
        <Table>
          <THead><TR><TH>Received</TH><TH>Event</TH><TH>Result</TH></TR></THead>
          <TBody>
            {(events ?? []).length === 0 ? <TR><TD colSpan={3} className="py-6 text-center text-ink-muted">No webhooks yet.</TD></TR> : events!.map((e) => (
              <TR key={e.id}><TD>{formatDateTime(e.created_at)}</TD><TD>{e.provider} · {e.event_type}</TD><TD>{e.processed_at ? <Badge tone="success">Processed</Badge> : e.error ? <span className="text-xs text-red-700">{e.error}</span> : <Badge tone="warning">Pending</Badge>}</TD></TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </>
  );
}
