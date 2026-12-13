import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { isNewerStatus } from "@/lib/whatsapp";
import { createAdminClient } from "@/server/db/admin";
import { serverEnv } from "@/server/env";
import { verifyWhatsAppSignature } from "@/server/integrations/whatsapp";
import { logActivity } from "@/server/services/activity";

export const runtime = "nodejs";

/**
 * WhatsApp Cloud API webhook. Add it in Meta App Dashboard > WhatsApp > Configuration:
 *   Callback URL  https://quotexa.in/api/webhooks/whatsapp
 *   Verify token  the same value as WHATSAPP_VERIFY_TOKEN
 *   Fields        messages
 *
 * GET answers Meta's one-time check. POST bodies are signed with the app
 * secret and checked before anything is read. Delivery updates move a
 * message's status forward; a customer's reply is passed to the person who
 * sent them the last message, as an in-app notification.
 */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const expected = serverEnv.whatsappVerifyToken;
  const given = p.get("hub.verify_token") ?? "";
  const ok = Boolean(expected) && p.get("hub.mode") === "subscribe" && given.length === expected!.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected!));
  if (!ok) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(p.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
}

type Status = { id: string; status: string; recipient_id?: string; errors?: { code?: number; title?: string; message?: string }[] };
type Incoming = { id: string; from: string; type: string; text?: { body?: string }; button?: { text?: string } };
type Payload = { object?: string; entry?: { changes?: { field?: string; value?: { statuses?: Status[]; messages?: Incoming[]; contacts?: { profile?: { name?: string } }[] } }[] }[] };

export async function POST(request: NextRequest) {
  if (!serverEnv.whatsappAppSecret) return NextResponse.json({ ok: false, error: "WhatsApp is not configured" }, { status: 503 });
  const raw = await request.text();
  if (!verifyWhatsAppSignature(raw, request.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ ok: false, error: "Invalid signature" }, { status: 401 });
  }
  let payload: Payload;
  try {
    payload = JSON.parse(raw) as Payload;
  } catch {
    return NextResponse.json({ ok: false, error: "Bad JSON" }, { status: 400 });
  }
  const admin = createAdminClient();
  try {
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== "messages" || !change.value) continue;
        for (const s of change.value.statuses ?? []) await applyStatus(admin, s);
        const name = change.value.contacts?.[0]?.profile?.name ?? null;
        for (const m of change.value.messages ?? []) await handleReply(admin, m, name);
      }
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[whatsapp webhook] failed", err);
    // 500 makes Meta retry later; every step above is safe to repeat.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

type Admin = ReturnType<typeof createAdminClient>;

async function applyStatus(admin: Admin, s: Status) {
  if (!s.id || !s.status) return;
  const { data: msg, error } = await admin.from("whatsapp_messages").select("id, organization_id, quotation_id, sent_by, status").eq("wa_message_id", s.id).maybeSingle();
  if (error) throw error;
  if (!msg || !isNewerStatus(msg.status, s.status)) return;
  const reason = s.status === "failed" ? (s.errors?.[0]?.title ?? s.errors?.[0]?.message ?? "Not delivered").slice(0, 300) : null;
  const { error: updateError } = await admin.from("whatsapp_messages").update({ status: s.status, error: reason }).eq("id", msg.id);
  if (updateError) throw updateError;
  if (s.status === "failed" && msg.quotation_id) {
    await logActivity({ organizationId: msg.organization_id, actorId: null, actorType: "system", entityType: "quotation", entityId: msg.quotation_id, action: "whatsapp_failed", metadata: { reason } });
    await notify(admin, msg.organization_id, msg.sent_by, "whatsapp_failed", "A WhatsApp message was not delivered", `${reason}. Share the link another way, for example by phone or email.`, `/quotations/${msg.quotation_id}`);
  }
}

async function handleReply(admin: Admin, m: Incoming, name: string | null) {
  if (!m.from || !/^[0-9]{8,15}$/.test(m.from)) return;
  // Each incoming message is handled once, even if Meta sends it again.
  const { data: fresh, error } = await admin
    .from("webhook_events")
    .upsert({ provider: "whatsapp", event_id: m.id, event_type: `message.${m.type}`, payload: { from: `…${m.from.slice(-4)}`, type: m.type } }, { onConflict: "provider,event_id", ignoreDuplicates: true })
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!fresh) return;

  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { data: last } = await admin.from("whatsapp_messages").select("organization_id, quotation_id, sent_by").eq("to_phone", m.from).gte("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (last?.quotation_id) {
    const text = (m.text?.body ?? m.button?.text ?? `(${m.type} message)`).slice(0, 1000);
    const { data: q } = await admin.from("quotations").select("number").eq("id", last.quotation_id).maybeSingle();
    await logActivity({ organizationId: last.organization_id, actorId: null, actorType: "customer", entityType: "quotation", entityId: last.quotation_id, action: "whatsapp_reply", metadata: { text: text.slice(0, 500) } });
    await notify(admin, last.organization_id, last.sent_by, "whatsapp_reply", `${name ?? "Your customer"} replied on WhatsApp${q ? ` about ${q.number}` : ""}`, `“${text}” Reply from your own phone: +${m.from}`, `/quotations/${last.quotation_id}`);
  }
  await admin.from("webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", "whatsapp").eq("event_id", m.id);
}

async function notify(admin: Admin, org: string, user: string | null, type: string, title: string, body: string, link: string) {
  if (!user) return;
  const { data: member } = await admin.from("organization_members").select("user_id").eq("organization_id", org).eq("user_id", user).eq("status", "active").maybeSingle();
  if (!member) return;
  const { error } = await admin.from("notifications").insert({ organization_id: org, user_id: user, type, title: title.slice(0, 200), body: body.slice(0, 2000), link });
  if (error) console.error("[whatsapp webhook] notification failed", error);
}
