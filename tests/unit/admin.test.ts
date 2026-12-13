import { describe, expect, it } from "vitest";
import { describeFeatures, describeLimits } from "@/lib/plans";
import { announcementSchema, planSchema } from "@/lib/validation/admin";

describe("admin plan form", () => {
  const base = { id: "", code: "growth", name: "Growth", description: "", priceMonthly: "999", priceYearly: "9990", trialDays: "14", sortOrder: "30", razorpayPlanIdMonthly: "plan_ABC12345", razorpayPlanIdYearly: "", limit_max_users: "10", limit_max_quotations_per_month: "", limit_max_products: "2000", limit_max_storage_mb: "5000", limit_max_whatsapp_per_month: "300", feature_approvals: "on" };

  it("turns blanks into unlimited and checkboxes into booleans", () => {
    const r = planSchema.parse(base) as Record<string, unknown>;
    expect(r.limit_max_users).toBe(10);
    expect(r.limit_max_quotations_per_month).toBeNull();
    expect(r.feature_approvals).toBe(true);
    expect(r.feature_customer_portal).toBe(false);
    expect(r.razorpayPlanIdYearly).toBeNull();
    expect(r.id).toBeNull();
  });

  it("rejects bad prices, codes and Razorpay ids", () => {
    expect(planSchema.safeParse({ ...base, priceMonthly: "-1" }).success).toBe(false);
    expect(planSchema.safeParse({ ...base, code: "Growth Plan" }).success).toBe(false);
    expect(planSchema.safeParse({ ...base, razorpayPlanIdMonthly: "abc" }).success).toBe(false);
  });

  it("describes plans in plain words", () => {
    expect(describeLimits({ max_users: 3, max_quotations_per_month: 50 })).toEqual(["3 team members", "50 quotations a month"]);
    expect(describeLimits({})).toEqual(["Unlimited team members"]);
    expect(describeLimits({ max_users: 3, max_whatsapp_per_month: 0 })).toEqual(["3 team members"]);
    expect(describeLimits({ max_users: 3, max_whatsapp_per_month: 300 })).toEqual(["3 team members", "300 WhatsApp messages a month"]);
    expect(describeFeatures({ approvals: true, teams: true })).toEqual(["Discount and margin approvals"]);
  });

  it("needs announcement end after start", () => {
    expect(announcementSchema.safeParse({ title: "Maintenance", body: "10 minutes", level: "info", startsAt: "2026-12-12T10:00", endsAt: "2026-12-12T09:00" }).success).toBe(false);
    expect(announcementSchema.safeParse({ title: "Maintenance", body: "10 minutes", level: "info", startsAt: "", endsAt: "" }).success).toBe(true);
  });
});
