import { describe, expect, it } from "vitest";
import { D } from "@/lib/money";
import { allocate, priceQuotation, PricingError, type PricingRule } from "@/lib/pricing/engine";

const line = (o: Partial<Parameters<typeof priceQuotation>[0]["lines"][number]> = {}) => ({ quantity: "1", listPrice: "1000", taxRate: "18", costPrice: "600", ...o });
const base = { isInterState: false };

describe("pricing engine: taxes", () => {
  it("splits GST into CGST and SGST within a state", () => {
    const r = priceQuotation({ ...base, lines: [line()] });
    expect(r.lines[0]).toMatchObject({ taxableAmount: "1000.00", cgst: "90.00", sgst: "90.00", igst: "0.00", lineTotal: "1180.00" });
    expect(r).toMatchObject({ subtotal: "1000.00", taxTotal: "180.00", grandTotal: "1180.00", costTotal: "600.00", grossProfit: "400.00", marginPercent: "40" });
  });
  it("charges IGST across states", () => {
    const r = priceQuotation({ isInterState: true, lines: [line({ taxRate: "12" })] });
    expect(r).toMatchObject({ igstTotal: "120.00", cgstTotal: "0.00", sgstTotal: "0.00", grandTotal: "1120.00" });
  });
  it("removes GST from tax-inclusive prices first", () => {
    const r = priceQuotation({ ...base, pricesIncludeTax: true, lines: [line({ listPrice: "1180" })] });
    expect(r.lines[0].listPrice).toBe("1000.00");
    expect(r.grandTotal).toBe("1180.00");
  });
  it("avoids floating-point errors", () => {
    const r = priceQuotation({ ...base, lines: [line({ listPrice: "0.10", quantity: "3", taxRate: "0" })] });
    expect(r.grandTotal).toBe("0.30");
    const odd = priceQuotation({ ...base, lines: [line({ listPrice: "33.33", quantity: "3", taxRate: "5" })] });
    expect(odd).toMatchObject({ subtotal: "99.99", cgstTotal: "2.50", sgstTotal: "2.50", grandTotal: "104.99" });
  });
  it("rounds the grand total to the rupee when asked and records the round-off", () => {
    const r = priceQuotation({ ...base, roundOff: true, lines: [line({ listPrice: "99.99", taxRate: "18" })] });
    expect(r).toMatchObject({ grandTotal: "118.00", roundOff: "0.01" });
  });
});

describe("pricing engine: discounts", () => {
  it("applies percent and fixed line discounts", () => {
    const r = priceQuotation({ ...base, lines: [line({ quantity: "2", discountType: "percent", discountValue: "10" }), line({ discountType: "fixed", discountValue: "150" })] });
    expect(r.lines[0]).toMatchObject({ grossAmount: "2000.00", discountAmount: "200.00", taxableAmount: "1800.00", lineDiscountPercent: "10" });
    expect(r.lines[1]).toMatchObject({ discountAmount: "150.00", taxableAmount: "850.00" });
    expect(r.discountTotal).toBe("350.00");
  });
  it("caps a fixed discount at the line value and warns", () => {
    const r = priceQuotation({ ...base, lines: [line({ discountType: "fixed", discountValue: "5000" })] });
    expect(r.lines[0].taxableAmount).toBe("0.00");
    expect(r.warnings[0]).toMatch(/capped/);
  });
  it("spreads a quote discount across lines so the parts add up to the paisa", () => {
    const r = priceQuotation({ ...base, quoteDiscountType: "fixed", quoteDiscountValue: "100", lines: [line({ listPrice: "1" }), line({ listPrice: "1" }), line({ listPrice: "1" }), line({ listPrice: "297" })] });
    const shares = r.lines.map((l) => D(l.quoteDiscountShare));
    expect(shares.reduce((a, b) => a.plus(b)).toFixed(2)).toBe("100.00");
    expect(r.quoteDiscount).toBe("100.00");
    expect(r.taxableTotal).toBe("200.00");
  });
  it("taxes after a percent quote discount and reports the effective discount", () => {
    const r = priceQuotation({ ...base, quoteDiscountType: "percent", quoteDiscountValue: "10", lines: [line()] });
    expect(r).toMatchObject({ quoteDiscount: "100.00", taxableTotal: "900.00", taxTotal: "162.00", grandTotal: "1062.00", effectiveDiscountPercent: "10" });
  });
  it("rejects negative values and percentages over 100", () => {
    expect(() => priceQuotation({ ...base, lines: [line({ quantity: "-1" })] })).toThrow(PricingError);
    expect(() => priceQuotation({ ...base, lines: [line({ quantity: "0" })] })).toThrow(/more than zero/);
    expect(() => priceQuotation({ ...base, lines: [line({ discountType: "percent", discountValue: "120" })] })).toThrow(PricingError);
    expect(() => priceQuotation({ ...base, lines: [line({ taxRate: "150" })] })).toThrow(PricingError);
  });
});

describe("pricing engine: rules", () => {
  const rule = (o: Partial<PricingRule>): PricingRule => ({ id: o.name ?? "r", name: "rule", scope: "all", discountType: "percent", discountValue: "5", priority: 100, stackable: false, ...o });
  const rules = [rule({ name: "Qty 10+", minQuantity: "10", discountValue: "5" }), rule({ name: "Qty 50+", minQuantity: "50", discountValue: "10" })];

  it("gives the best quantity break, not both", () => {
    expect(priceQuotation({ ...base, rules, lines: [line({ quantity: "9" })] }).lines[0].unitPrice).toBe("1000.00");
    expect(priceQuotation({ ...base, rules, lines: [line({ quantity: "10" })] }).lines[0].unitPrice).toBe("950.00");
    const big = priceQuotation({ ...base, rules, lines: [line({ quantity: "50" })] }).lines[0];
    expect(big.unitPrice).toBe("900.00");
    expect(big.appliedRules.map((a) => a.name)).toEqual(["Qty 50+"]);
  });
  it("matches customer, category and product rules only where they apply", () => {
    const scoped = [
      rule({ name: "VIP", scope: "customer", customerId: "c1", discountValue: "3", stackable: true }),
      rule({ name: "Kitchens", scope: "category", categoryId: "cat1", discountType: "fixed", discountValue: "50" }),
      rule({ name: "Hinge", scope: "product", productId: "p9", discountValue: "50" }),
    ];
    const r = priceQuotation({ ...base, rules: scoped, customerId: "c1", lines: [line({ categoryId: "cat1", productId: "p1" }), line({ productId: "p2" })] });
    expect(r.lines[0].appliedRules.map((a) => a.name)).toEqual(["Kitchens", "VIP"]);
    expect(r.lines[0].unitPrice).toBe("921.50"); // 1000 - 50 = 950, then 3% = 28.50
    expect(r.lines[1].appliedRules.map((a) => a.name)).toEqual(["VIP"]);
  });
  it("ignores inactive and out-of-date rules", () => {
    const at = new Date("2026-06-01T00:00:00Z");
    const r = priceQuotation({ ...base, at, rules: [rule({ isActive: false }), rule({ name: "later", startsAt: "2026-07-01T00:00:00Z" }), rule({ name: "past", endsAt: "2026-05-01T00:00:00Z" })], lines: [line()] });
    expect(r.lines[0].unitPrice).toBe("1000.00");
  });
  it("never lets a fixed rule push the price below zero", () => {
    const r = priceQuotation({ ...base, rules: [rule({ discountType: "fixed", discountValue: "5000" })], lines: [line()] });
    expect(r.lines[0].unitPrice).toBe("0.00");
  });
});

describe("pricing engine: optional items, charges, margin", () => {
  it("leaves optional items out of the totals", () => {
    const r = priceQuotation({ ...base, lines: [line(), line({ isOptional: true, listPrice: "500" })] });
    expect(r).toMatchObject({ grandTotal: "1180.00", optionalTotal: "590.00" });
  });
  it("adds taxed charges such as installation and delivery", () => {
    const r = priceQuotation({ ...base, lines: [line()], charges: [{ kind: "installation", label: "Installation", amount: "500", taxRate: "18" }, { kind: "shipping", label: "Delivery", amount: "200", taxRate: "0" }] });
    expect(r).toMatchObject({ chargesTotal: "700.00", taxableTotal: "1700.00", taxTotal: "270.00", grandTotal: "1970.00" });
    expect(r.grossProfit).toBe("400.00"); // charges are not counted as product profit
  });
  it("warns when margin is below the business minimum", () => {
    const r = priceQuotation({ ...base, minimumMarginPercent: "25", lines: [line({ discountType: "percent", discountValue: "30" })] });
    expect(r.marginPercent).toBe("14.286");
    expect(r.warnings.join()).toMatch(/below the minimum of 25%/);
  });
});

describe("allocate", () => {
  it("splits in proportion and preserves the total", () => {
    expect(allocate(D("10"), [D(1), D(1), D(1)]).map((x) => x.toFixed(2))).toEqual(["3.34", "3.33", "3.33"]);
    expect(allocate(D("0"), [D(1)])[0].toFixed(2)).toBe("0.00");
    expect(allocate(D("5"), [D(0), D(0)]).map((x) => x.toFixed(2))).toEqual(["0.00", "0.00"]);
  });
});

describe("amount in words", async () => {
  const { amountInWordsINR } = await import("@/lib/money");
  it("uses lakh and crore", () => {
    expect(amountInWordsINR("1180")).toBe("Rupees One Thousand One Hundred Eighty Only");
    expect(amountInWordsINR("125000.50")).toBe("Rupees One Lakh Twenty Five Thousand and Fifty Paise Only");
    expect(amountInWordsINR("23456789")).toBe("Rupees Two Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine Only");
    expect(amountInWordsINR("0")).toBe("Rupees Zero Only");
  });
});
