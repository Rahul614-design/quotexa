import "server-only";
import { addDays, localDate } from "@/lib/dates";
import { D, Decimal, sum, toMoney } from "@/lib/money";
import { QUOTATION_STATUSES, type QuotationStatus } from "@/lib/status";
import { createClient } from "@/server/db/server";

/**
 * Dashboard figures, computed from real rows. Queries run with the user's
 * session, so RLS decides what is counted (a sales executive sees their own
 * quotations; managers and above see the whole organization).
 *
 * Definitions (also shown to users as tooltips):
 *  - Quoted value: grand total of quotations dated in the range, excluding drafts and cancelled.
 *  - Accepted value: grand total of quotations accepted in the range.
 *  - Converted revenue: payments received (captured) in the range.
 *  - Outstanding: accepted quotations' totals minus payments received against them (all time).
 *  - Conversion rate: accepted ÷ decided (accepted + rejected + expired) among quotations dated in the range.
 */
export async function getDashboard(organizationId: string, from: string, to: string, timeZone = "Asia/Kolkata") {
  const supabase = await createClient();
  const today = localDate(new Date(), timeZone);
  const fromTs = `${from}T00:00:00+05:30`;
  const toTs = `${addDays(to, 1)}T00:00:00+05:30`;
  const twelveMonthsAgo = `${addDays(`${today.slice(0, 7)}-01`, -334).slice(0, 7)}-01`;

  const [inRange, acceptedInRange, allAccepted, paymentsInRange, payments12m, accepted12m, recent, expiring] = await Promise.all([
    supabase.from("quotations").select("id, status, grand_total").eq("organization_id", organizationId).is("deleted_at", null).gte("quote_date", from).lte("quote_date", to).limit(10000),
    supabase.from("quotations").select("id, customer_id, grand_total").eq("organization_id", organizationId).is("deleted_at", null).eq("status", "accepted").gte("accepted_at", fromTs).lt("accepted_at", toTs).limit(10000),
    supabase.from("quotations").select("id, grand_total").eq("organization_id", organizationId).is("deleted_at", null).eq("status", "accepted").limit(10000),
    supabase.from("payments").select("amount").eq("organization_id", organizationId).eq("status", "captured").gte("paid_at", fromTs).lt("paid_at", toTs).limit(10000),
    supabase.from("payments").select("amount, paid_at").eq("organization_id", organizationId).eq("status", "captured").gte("paid_at", `${twelveMonthsAgo}T00:00:00+05:30`).limit(20000),
    supabase.from("quotations").select("grand_total, accepted_at").eq("organization_id", organizationId).is("deleted_at", null).eq("status", "accepted").gte("accepted_at", `${twelveMonthsAgo}T00:00:00+05:30`).limit(20000),
    supabase.from("quotations").select("id, number, title, status, grand_total, quote_date, customer:customers(name, company_name)").eq("organization_id", organizationId).is("deleted_at", null).order("created_at", { ascending: false }).limit(6),
    supabase.from("quotations").select("id, number, title, valid_until, grand_total").eq("organization_id", organizationId).is("deleted_at", null).in("status", ["approved", "sent", "viewed"]).gte("valid_until", today).lte("valid_until", addDays(today, 7)).order("valid_until").limit(10),
  ]);
  for (const r of [inRange, acceptedInRange, allAccepted, paymentsInRange, payments12m, accepted12m, recent, expiring]) {
    if (r.error) throw new Error(`Dashboard query failed: ${r.error.message}`);
  }

  const counts = Object.fromEntries(QUOTATION_STATUSES.map((s) => [s, 0])) as Record<QuotationStatus, number>;
  for (const q of inRange.data!) counts[q.status as QuotationStatus]++;
  const quoted = sum(inRange.data!.filter((q) => q.status !== "draft" && q.status !== "cancelled").map((q) => q.grand_total));
  const acceptedValue = sum(acceptedInRange.data!.map((q) => q.grand_total));
  const revenue = sum(paymentsInRange.data!.map((p) => p.amount));
  const decided = counts.accepted + counts.rejected + counts.expired;
  const conversion = decided === 0 ? null : new Decimal(counts.accepted).div(decided).times(100);

  // Outstanding: accepted totals minus captured payments linked to those quotations.
  const acceptedIds = allAccepted.data!.map((q) => q.id);
  let paidAgainstAccepted = new Decimal(0);
  for (let i = 0; i < acceptedIds.length; i += 300) {
    const { data, error } = await supabase.from("payments").select("amount").eq("organization_id", organizationId).eq("status", "captured").in("quotation_id", acceptedIds.slice(i, i + 300));
    if (error) throw new Error(`Dashboard query failed: ${error.message}`);
    paidAgainstAccepted = paidAgainstAccepted.plus(sum(data.map((p) => p.amount)));
  }
  const outstandingRaw = sum(allAccepted.data!.map((q) => q.grand_total)).minus(paidAgainstAccepted);

  // Monthly series for the last 12 months (in the organization's time zone).
  const months: { key: string; label: string; revenue: string; accepted: string }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - i);
    const key = d.toISOString().slice(0, 7);
    months.push({ key, label: d.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }), revenue: "0", accepted: "0" });
  }
  const byMonth = new Map(months.map((m) => [m.key, m]));
  for (const p of payments12m.data!) {
    const m = byMonth.get(localDate(new Date(p.paid_at), timeZone).slice(0, 7));
    if (m) m.revenue = toMoney(D(m.revenue).plus(D(p.amount)));
  }
  for (const q of accepted12m.data!) {
    const m = byMonth.get(localDate(new Date(q.accepted_at!), timeZone).slice(0, 7));
    if (m) m.accepted = toMoney(D(m.accepted).plus(D(q.grand_total)));
  }

  // Top customers by accepted value in range.
  const custTotals = new Map<string, Decimal>();
  for (const q of acceptedInRange.data!) custTotals.set(q.customer_id, (custTotals.get(q.customer_id) ?? new Decimal(0)).plus(D(q.grand_total)));
  const topCustomerIds = [...custTotals.entries()].sort((a, b) => b[1].cmp(a[1])).slice(0, 5);
  let topCustomers: { id: string; name: string; value: string }[] = [];
  if (topCustomerIds.length) {
    const { data } = await supabase.from("customers").select("id, name, company_name").in("id", topCustomerIds.map(([id]) => id));
    const names = new Map((data ?? []).map((c) => [c.id, c.company_name || c.name]));
    topCustomers = topCustomerIds.map(([id, v]) => ({ id, name: names.get(id) ?? "Customer", value: toMoney(v) }));
  }

  // Top products by accepted line value in range.
  let topProducts: { id: string; name: string; value: string; qty: string }[] = [];
  const accIds = acceptedInRange.data!.map((q) => q.id);
  if (accIds.length) {
    const prodTotals = new Map<string, { name: string; value: Decimal; qty: Decimal }>();
    for (let i = 0; i < accIds.length; i += 300) {
      const { data } = await supabase.from("quotation_items").select("product_id, name, taxable_amount, quantity").eq("organization_id", organizationId).in("quotation_id", accIds.slice(i, i + 300)).not("product_id", "is", null);
      for (const it of data ?? []) {
        const cur = prodTotals.get(it.product_id!) ?? { name: it.name, value: new Decimal(0), qty: new Decimal(0) };
        cur.value = cur.value.plus(D(it.taxable_amount));
        cur.qty = cur.qty.plus(D(it.quantity));
        prodTotals.set(it.product_id!, cur);
      }
    }
    topProducts = [...prodTotals.entries()].sort((a, b) => b[1].value.cmp(a[1].value)).slice(0, 5).map(([id, v]) => ({ id, name: v.name, value: toMoney(v.value), qty: v.qty.toString() }));
  }

  return {
    counts,
    total: inRange.data!.length,
    sentCount: counts.sent + counts.viewed,
    quoted: toMoney(quoted),
    acceptedValue: toMoney(acceptedValue),
    revenue: toMoney(revenue),
    outstanding: toMoney(outstandingRaw.isNegative() ? 0 : outstandingRaw),
    conversion: conversion ? conversion.toDecimalPlaces(1).toString() : null,
    months,
    recent: (recent.data ?? []).map((q) => {
      const c = q.customer as unknown as { name: string; company_name: string | null } | null;
      return { id: q.id, number: q.number, title: q.title, status: q.status, total: q.grand_total, date: q.quote_date, customer: c?.company_name || c?.name || "" };
    }),
    expiring: expiring.data ?? [],
    topCustomers,
    topProducts,
  };
}

export async function getRecentActivity(organizationId: string, limit = 8) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("activity_logs").select("id, entity_type, entity_id, action, actor_id, actor_type, created_at, metadata").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(limit);
  if (error) throw new Error(`Could not load activity: ${error.message}`);
  return data ?? [];
}

export async function getPendingFollowUps(organizationId: string, limit = 6) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("follow_ups")
    .select("id, type, due_at, notes, quotation_id, customer_id, assigned_to, customer:customers(name, company_name), quotation:quotations(number)")
    .eq("organization_id", organizationId)
    .eq("status", "pending")
    .order("due_at")
    .limit(limit);
  if (error) throw new Error(`Could not load follow-ups: ${error.message}`);
  return data ?? [];
}
