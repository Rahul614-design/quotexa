/** Payments, receipts, Razorpay link capture and the sales report, run against the real functions. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SalesReport } from "@/server/services/reports";
import { addMember, admin, asUser, closePool, createOrg, createUser, hasTestDb, pgError } from "../support/db";

const d = hasTestDb ? describe : describe.skip;
let owner: string, sales: string, other: string, org: string, org2: string, customer: string;

const totals = (grand: string) => ({ subtotal: grand, discount_total: "0", charges_total: "0", taxable_total: grand, cgst_total: "0", sgst_total: "0", igst_total: "0", tax_total: "0", round_off: "0", grand_total: grand, cost_total: "600", gross_profit: String(Number(grand) - 600), margin_percent: "40", effective_discount_percent: "0" });
const item = (amount: string) => ({ position: 0, name: "Modular kitchen", unit: "nos", quantity: "1", list_price: amount, unit_price: amount, cost_price: "600", taxable_amount: amount, tax_rate: "0", cgst_amount: "0", sgst_amount: "0", igst_amount: "0", tax_amount: "0", line_total: amount });
const svc = <T,>(sql: string, params: unknown[]) => asUser(null, async (q) => q<T>(sql, params), { role: "service_role", commit: true });

async function quote(grand = "1000", status: "draft" | "sent" | "accepted" = "accepted") {
  const [row] = await svc<{ id: string }>("select * from public.save_quotation($1, $2, $3)", [org, sales, JSON.stringify({ title: "Kitchen", customer_id: customer, owner_id: sales, quote_date: "2026-12-10", valid_until: "2099-12-31", totals: totals(grand), items: [item(grand)], charges: [] })]);
  if (status !== "draft") await svc("select public.transition_quotation($1, $2, $3, 'sent')", [org, row.id, sales]);
  if (status === "accepted") await svc("select public.transition_quotation($1, $2, $3, 'accepted')", [org, row.id, sales]);
  return row.id;
}
type Pay = { id: string; amount: string; receipt_number: string; is_advance: boolean; status: string };
const pay = (qid: string, amount: string, mode = "upi", paid_at = "2026-12-10") =>
  svc<Pay>("select * from public.record_payment($1, $2, $3)", [org, owner, JSON.stringify({ quotation_id: qid, amount, mode, paid_at, reference: "UTR1" })]).then((r) => r[0]);

d("payments and reports", () => {
  beforeAll(async () => {
    [owner, sales, other] = (await Promise.all([createUser(), createUser(), createUser()])).map((u) => u.id);
    org = await createOrg(owner, "Pay Interiors");
    org2 = await createOrg(other, "Other Co");
    await addMember(org, sales, "sales_executive");
    [{ id: customer }] = await admin<{ id: string }>(`insert into public.customers (organization_id, name, created_by) values ($1, 'Mehta', $2) returning id`, [org, owner]);
  });
  afterAll(closePool);

  it("records partial payments with receipt numbers and stops overpayment", async () => {
    const q = await quote("1000");
    const p1 = await pay(q, "400");
    expect(p1).toMatchObject({ amount: "400.00", is_advance: false, status: "captured" });
    expect(p1.receipt_number).toMatch(/^RCPT\/2026-27\/0001$/);
    const p2 = await pay(q, "600", "cash");
    expect(p2.receipt_number).toBe("RCPT/2026-27/0002");
    expect(await pgError(() => pay(q, "0.01"))).toMatchObject({ message: expect.stringMatching(/more than the balance due \(0\.00\)/) });
  });

  it("treats payments before acceptance as advances and refuses drafts", async () => {
    const sent = await quote("500", "sent");
    expect((await pay(sent, "100")).is_advance).toBe(true);
    const draft = await quote("500", "draft");
    expect(await pgError(() => pay(draft, "100"))).toMatchObject({ message: expect.stringMatching(/approved, sent or accepted/) });
  });

  it("rejects zero, future dates, Razorpay mode and other organizations' quotations", async () => {
    const q = await quote("1000");
    expect(await pgError(() => pay(q, "0"))).toMatchObject({ message: expect.stringMatching(/more than zero/) });
    expect(await pgError(() => pay(q, "10", "upi", "2099-01-01"))).toMatchObject({ message: expect.stringMatching(/future/) });
    expect(await pgError(() => pay(q, "10", "razorpay"))).toMatchObject({ message: expect.stringMatching(/automatically/) });
    const err = await pgError(() => svc("select * from public.record_payment($1, $2, $3)", [org2, other, JSON.stringify({ quotation_id: q, amount: "10", mode: "cash" })]));
    expect(err?.message).toMatch(/not found/);
  });

  it("voids a payment with a reason, which frees the balance", async () => {
    const q = await quote("300");
    const p = await pay(q, "300");
    expect(await pgError(() => svc("select * from public.void_payment($1, $2, $3, $4)", [org, owner, p.id, ""]))).toMatchObject({ message: expect.stringMatching(/reason/) });
    await svc("select * from public.void_payment($1, $2, $3, $4)", [org, owner, p.id, "Cheque bounced"]);
    expect((await pay(q, "300")).status).toBe("captured");
  });

  it("is not callable by signed-in users directly", async () => {
    const q = await quote("100");
    const err = await pgError(() => asUser(owner, (sql) => sql("select * from public.record_payment($1, $2, $3)", [org, owner, JSON.stringify({ quotation_id: q, amount: "10", mode: "cash" })])));
    expect(err?.code).toBe("42501");
  });

  it("captures a Razorpay link once, checks the amount, and reserves open links", async () => {
    const q = await quote("2000");
    const link = `plink_${Math.random().toString(36).slice(2)}`;
    await svc("select * from public.add_payment_link($1, $2, $3, $4, $5, $6)", [org, owner, q, "1500", link, "https://rzp.io/i/abc"]);
    expect(await pgError(() => svc("select public.check_link_amount($1, $2, $3)", [org, q, "600"]))).toMatchObject({ message: expect.stringMatching(/open links \(500\.00\)/) });
    expect(await pgError(() => svc("select * from public.capture_link_payment($1, $2, $3, now())", [link, "pay_1", 100]))).toMatchObject({ message: expect.stringMatching(/does not match/) });
    const [c1] = await svc<Pay>("select * from public.capture_link_payment($1, $2, $3, now())", [link, `pay_${link}`, 150000]);
    const [c2] = await svc<Pay>("select * from public.capture_link_payment($1, $2, $3, now())", [link, `pay_${link}`, 150000]);
    expect(c1.status).toBe("captured");
    expect(c2.receipt_number).toBe(c1.receipt_number);
    const notes = await admin(`select 1 from public.notifications where organization_id = $1 and user_id = $2 and type = 'payment_received'`, [org, sales]);
    expect(notes.length).toBe(1);
  });

  it("lets sales executives read payments on their quotations only through RLS", async () => {
    const rows = await asUser(sales, (sql) => sql<{ id: string }>("select id from public.payments where organization_id = $1", [org]));
    expect(rows.length).toBeGreaterThan(0);
    const outsider = await asUser(other, (sql) => sql<{ id: string }>("select id from public.payments where organization_id = $1", [org]));
    expect(outsider).toEqual([]);
  });

  it("builds the sales report", async () => {
    const [{ sales_report: r }] = await svc<{ sales_report: SalesReport }>("select public.sales_report($1, $2, $3, null)", [org, "2026-12-01", "2026-12-31"]);
    expect(Number(r.summary.created_count)).toBeGreaterThanOrEqual(7);
    expect(Number(r.summary.accepted_value)).toBeGreaterThan(0);
    expect(Number(r.summary.collected)).toBeGreaterThan(0);
    expect(r.monthly).toHaveLength(1);
    expect(r.by_customer[0].name).toBe("Mehta");
    expect(r.by_product[0].name).toBe("Modular kitchen");
    expect(r.by_owner.map((o) => o.id)).toContain(sales);
    expect(r.discount_bands).toHaveLength(5);
    expect(r.outstanding.every((o) => Number(o.balance) > 0)).toBe(true);
    const [{ sales_report: none }] = await svc<{ sales_report: SalesReport }>("select public.sales_report($1, $2, $3, $4)", [org, "2026-12-01", "2026-12-31", owner]);
    expect(Number(none.summary.created_count)).toBe(0);
  });
});
