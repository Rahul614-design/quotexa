import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/server/db/admin";
import { isRazorpayConfigured, verifyWebhookSignature } from "@/server/integrations/razorpay";
import { handleSubscriptionEvent } from "@/server/services/billing-webhook";
import { logActivity } from "@/server/services/activity";

export const runtime = "nodejs";

type Entity = Record<string, unknown> & { id: string };
type RazorpayEvent = { event: string; created_at?: number; payload: Record<string, { entity: Entity } | undefined> };

/**
 * Razorpay webhook. Add it in Razorpay Dashboard > Settings > Webhooks:
 *   URL     https://quotexa.in/api/webhooks/razorpay
 *   Secret  the same value as RAZORPAY_WEBHOOK_SECRET
 *   Events  payment_link.paid, payment_link.expired, payment_link.cancelled,
 *           subscription.activated, subscription.charged, subscription.pending,
 *           subscription.halted, subscription.cancelled, subscription.completed,
 *           subscription.resumed
 *
 * The signature is checked on the raw body before anything is read. Each event
 * is stored once (webhook_events is unique on provider + event id), so Razorpay's
 * retries are harmless. Amounts come from Razorpay and are checked against the
 * amount saved when the link was made.
 */
export async function POST(request: NextRequest) {
  if (!isRazorpayConfigured()) return NextResponse.json({ ok: false, error: "Razorpay is not configured" }, { status: 503 });
  const raw = await request.text();
  if (!verifyWebhookSignature(raw, request.headers.get("x-razorpay-signature"))) {
    return NextResponse.json({ ok: false, error: "Invalid signature" }, { status: 401 });
  }
  let event: RazorpayEvent;
  try {
    event = JSON.parse(raw) as RazorpayEvent;
  } catch {
    return NextResponse.json({ ok: false, error: "Bad JSON" }, { status: 400 });
  }
  const eventId = request.headers.get("x-razorpay-event-id") ?? `${event.event}:${event.created_at ?? ""}:${raw.length}`;
  const admin = createAdminClient();

  const { data: stored, error: storeError } = await admin
    .from("webhook_events")
    .upsert({ provider: "razorpay", event_id: eventId, event_type: event.event, payload: event }, { onConflict: "provider,event_id", ignoreDuplicates: true })
    .select("id")
    .maybeSingle();
  if (storeError) {
    console.error("[razorpay webhook] store failed", storeError);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  if (!stored) {
    // Seen before. If it was processed, acknowledge; otherwise process it again.
    const { data: prior } = await admin.from("webhook_events").select("id, processed_at").eq("provider", "razorpay").eq("event_id", eventId).single();
    if (prior?.processed_at) return NextResponse.json({ ok: true, duplicate: true });
  }

  try {
    await handle(event, admin);
    await admin.from("webhook_events").update({ processed_at: new Date().toISOString(), error: null }).eq("provider", "razorpay").eq("event_id", eventId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[razorpay webhook] failed", event.event, message);
    await admin.from("webhook_events").update({ error: message.slice(0, 1000) }).eq("provider", "razorpay").eq("event_id", eventId);
    // 500 makes Razorpay retry later.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

async function handle(event: RazorpayEvent, admin: ReturnType<typeof createAdminClient>) {
  const link = event.payload.payment_link?.entity;
  const payment = event.payload.payment?.entity;
  switch (event.event) {
    case "payment_link.paid": {
      if (!link || !payment) throw new Error("payment_link.paid without link or payment");
      const paidAt = typeof payment.created_at === "number" ? new Date(payment.created_at * 1000).toISOString() : null;
      const { data, error } = await admin.rpc("capture_link_payment", { p_link_id: link.id, p_payment_id: payment.id, p_amount_paise: Number(payment.amount), p_paid_at: paidAt });
      if (error) throw new Error(`capture_link_payment: ${error.message}`);
      const row = data as { id: string; organization_id: string; quotation_id: string; amount: string; receipt_number: string };
      await logActivity({ organizationId: row.organization_id, actorId: null, actorType: "system", entityType: "quotation", entityId: row.quotation_id, action: "payment_received_online", metadata: { payment_id: row.id, amount: row.amount, receipt: row.receipt_number } });
      return;
    }
    case "payment_link.expired":
    case "payment_link.cancelled": {
      if (!link) return;
      const { error } = await admin.rpc("close_payment_link", { p_link_id: link.id, p_status: event.event.split(".")[1] });
      if (error) throw new Error(`close_payment_link: ${error.message}`);
      return;
    }
    default:
      if (event.event.startsWith("subscription.")) return handleSubscriptionEvent(event, admin);
      // Other events are stored for reference only.
      return;
  }
}
