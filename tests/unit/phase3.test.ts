import { describe, expect, it } from "vitest";
import { financialYear, resolveRange } from "@/lib/dates";
import { D, formatINR, sum, toMoney } from "@/lib/money";
import { customerSchema, toAddresses } from "@/lib/validation/customer";
import { productSchema } from "@/lib/validation/product";
import { ilikeTerm, orIlike } from "@/server/db/search";

describe("date ranges (India time)", () => {
  // 2026-12-31 20:00 UTC is already 1 January 2027 in India.
  const now = new Date("2026-12-31T20:00:00Z");
  it("uses the Indian calendar date for today", () => {
    expect(resolveRange("today", undefined, undefined, now)).toMatchObject({ from: "2027-01-01", to: "2027-01-01" });
  });
  it("computes presets inclusively", () => {
    expect(resolveRange("7d", undefined, undefined, now)).toMatchObject({ from: "2026-12-26", to: "2027-01-01" });
    expect(resolveRange("month", undefined, undefined, now)).toMatchObject({ from: "2027-01-01" });
    expect(resolveRange("year", undefined, undefined, now)).toMatchObject({ from: "2027-01-01" });
  });
  it("accepts a valid custom range and falls back to 30 days otherwise", () => {
    expect(resolveRange("custom", "2026-04-01", "2026-06-30", now)).toMatchObject({ preset: "custom", from: "2026-04-01", to: "2026-06-30" });
    expect(resolveRange("custom", "2026-06-30", "2026-04-01", now).preset).toBe("30d");
    expect(resolveRange("custom", "junk", "2026-04-01", now).preset).toBe("30d");
    expect(resolveRange("nonsense", undefined, undefined, now)).toMatchObject({ preset: "30d", from: "2026-12-03", to: "2027-01-01" });
  });
  it("labels Indian financial years from April", () => {
    expect(financialYear("2026-03-31")).toBe("2025-26");
    expect(financialYear("2026-04-01")).toBe("2026-27");
    expect(financialYear("2099-12-01")).toBe("2099-00");
  });
});

describe("money", () => {
  it("adds without floating-point error and rounds half up to paise", () => {
    expect(toMoney(sum(["0.1", "0.2"]))).toBe("0.30");
    expect(toMoney("2.345")).toBe("2.35");
    expect(toMoney(D("10").div(3))).toBe("3.33");
    expect(toMoney(null)).toBe("0.00");
  });
  it("formats rupees with Indian grouping", () => {
    expect(formatINR("1250000.5")).toBe("₹12,50,000.50");
  });
});

describe("search terms", () => {
  it("strips characters that could change the database filter", () => {
    expect(ilikeTerm("acme),id.eq.1,(name")).toBe("acme id eq 1 name");
    expect(ilikeTerm("50% *off*")).toBe("50 off");
    expect(ilikeTerm("   ")).toBeNull();
    expect(ilikeTerm("x".repeat(200))).toHaveLength(80);
  });
  it("builds an or-filter over several columns", () => {
    expect(orIlike(["name", "email"], "ram")).toBe("name.ilike.*ram*,email.ilike.*ram*");
  });
});

describe("customer validation", () => {
  const base = { type: "business", name: "Sharma Interiors", status: "active" };
  it("checks the GSTIN state against the billing state", () => {
    expect(customerSchema.safeParse({ ...base, gstin: "27AAPFU0939F1ZV", billingState: "27" }).success).toBe(true);
    const bad = customerSchema.safeParse({ ...base, gstin: "27AAPFU0939F1ZV", billingState: "29" });
    expect(bad.success).toBe(false);
  });
  it("rejects a bad PIN code and copies billing to shipping when asked", () => {
    expect(customerSchema.safeParse({ ...base, billingPostal: "1234" }).success).toBe(false);
    const ok = customerSchema.parse({ ...base, billingLine1: "12 MG Road", billingCity: "Pune", billingState: "27", billingPostal: "411001", sameAsBilling: "on" });
    expect(toAddresses(ok).shipping).toEqual(toAddresses(ok).billing);
  });
});

describe("product validation", () => {
  const base = { kind: "product", name: "Base cabinet", unit: "nos", sellingPrice: "12500.50", taxRate: "18" };
  it("accepts exact money text and parses attributes", () => {
    const p = productSchema.parse({ ...base, attributes: JSON.stringify([{ key: "Finish", value: "Matte" }, { key: "", value: "x" }]) });
    expect(p.sellingPrice).toBe("12500.50");
    expect(p.attributes).toEqual({ Finish: "Matte" });
  });
  it("rejects floats with too many decimals, negative prices, bad GST and HSN", () => {
    expect(productSchema.safeParse({ ...base, sellingPrice: "10.555" }).success).toBe(false);
    expect(productSchema.safeParse({ ...base, sellingPrice: "-5" }).success).toBe(false);
    expect(productSchema.safeParse({ ...base, taxRate: "101" }).success).toBe(false);
    expect(productSchema.safeParse({ ...base, hsnSac: "12" }).success).toBe(false);
    expect(productSchema.safeParse({ ...base, attributes: "{not json" }).success).toBe(false);
  });
});
