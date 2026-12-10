import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { publicEnv } from "@/lib/env";
import { formatDate, formatDateTime, localDate, addDays } from "@/lib/dates";
import { createAdminClient } from "@/server/db/admin";
import { emailLayout, isEmailConfigured, sendEmail } from "@/server/integrations/email";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Daily job (Vercel Cron, see vercel.json), 9:00 AM India time:
 *   1. Marks quotations past their validity date as expired, and ends free trials past their end date.
 *   2. Emails each team member a digest of follow-ups due today or overdue,
 *      and their quotations expiring in the next 3 days (only if email is set up).
 *
 * Protected by CRON_SECRET: Vercel sends it as a Bearer token. Without the
 * secret configured, the job is off and returns 503.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "CRON_SECRET is not set; daily jobs are off." }, { status: 503 });
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return NextResponse.json({ ok: false }, { status: 401 });

  const admin = createAdminClient();
  const { data: expired, error: expireError } = await admin.rpc("expire_quotations");
  if (expireError) console.error("[cron] expire_quotations failed", expireError);
  const { data: trialsEnded, error: trialError } = await admin.rpc("expire_trials");
  if (trialError) console.error("[cron] expire_trials failed", trialError);

  let emailsSent = 0;
  if (isEmailConfigured()) {
    const today = localDate(new Date());
    const endOfToday = `${today}T23:59:59+05:30`;
    const [followUps, expiring] = await Promise.all([
      admin.from("follow_ups").select("id, organization_id, assigned_to, type, due_at, notes, customer:customers(name, company_name), quotation:quotations(number)").eq("status", "pending").lte("due_at", endOfToday).is("reminder_sent_at", null).limit(5000),
      admin.from("quotations").select("id, organization_id, owner_id, number, title, valid_until, grand_total").is("deleted_at", null).in("status", ["sent", "viewed", "approved"]).gte("valid_until", today).lte("valid_until", addDays(today, 3)).limit(5000),
    ]);
    type Item = { line: string };
    const byUser = new Map<string, { org: string; items: Item[]; followUpIds: string[] }>();
    const bucket = (org: string, user: string) => {
      const k = `${org}:${user}`;
      if (!byUser.has(k)) byUser.set(k, { org, items: [], followUpIds: [] });
      return byUser.get(k)!;
    };
    for (const f of followUps.data ?? []) {
      const c = f.customer as unknown as { name: string; company_name: string | null } | null;
      const q = f.quotation as unknown as { number: string } | null;
      const b = bucket(f.organization_id, f.assigned_to);
      b.items.push({ line: `Follow-up (${f.type.replace("_", " ")}) with ${c?.company_name || c?.name || "customer"}${q ? ` about ${q.number}` : ""}, due ${formatDateTime(f.due_at)}${f.notes ? `: ${f.notes.slice(0, 140)}` : ""}` });
      b.followUpIds.push(f.id);
    }
    for (const q of expiring.data ?? []) {
      bucket(q.organization_id, q.owner_id).items.push({ line: `Quotation ${q.number} (${q.title}) expires on ${formatDate(q.valid_until)}` });
    }
    if (byUser.size > 0) {
      const userIds = [...new Set([...byUser.keys()].map((k) => k.split(":")[1]))];
      const { data: profiles } = await admin.from("profiles").select("id, full_name, email").in("id", userIds);
      const { data: members } = await admin.from("organization_members").select("organization_id, user_id").eq("status", "active").in("user_id", userIds);
      const active = new Set((members ?? []).map((m) => `${m.organization_id}:${m.user_id}`));
      const profile = new Map((profiles ?? []).map((p) => [p.id, p]));
      for (const [k, b] of byUser) {
        const p = profile.get(k.split(":")[1]);
        if (!p?.email || !active.has(k)) continue;
        try {
          const { html, text } = emailLayout({
            heading: "Your follow-ups for today",
            paragraphs: [`Hi ${p.full_name || "there"}, here is what needs your attention:`, ...b.items.slice(0, 30).map((i) => `• ${i.line}`)],
            cta: { label: "Open Quotexa", url: `${publicEnv.siteUrl}/follow-ups` },
          });
          await sendEmail({ to: p.email, subject: `Quotexa: ${b.items.length} item${b.items.length === 1 ? "" : "s"} need${b.items.length === 1 ? "s" : ""} attention today`, html, text });
          emailsSent++;
          if (b.followUpIds.length) await admin.from("follow_ups").update({ reminder_sent_at: new Date().toISOString() }).in("id", b.followUpIds);
        } catch (err) {
          console.error("[cron] reminder email failed", err);
        }
      }
    }
  }
  return NextResponse.json({ ok: true, expired: expired ?? 0, trialsEnded: trialsEnded ?? 0, emailsSent, emailConfigured: isEmailConfigured() });
}
