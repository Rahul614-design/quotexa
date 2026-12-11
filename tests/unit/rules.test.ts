import { describe, expect, it } from "vitest";
import { approvalRuleSchema } from "@/lib/validation/rules";

const base = { id: "", name: "Big discounts", conditionType: "discount_percent_above", threshold: "8", level: "1", approverRole: "owner", mode: "sequential", isActive: "on" };

describe("approval rule validation", () => {
  it("accepts a percentage between 0 and 100", () => {
    expect(approvalRuleSchema.safeParse(base).success).toBe(true);
  });
  it("refuses a percentage above 100", () => {
    const r = approvalRuleSchema.safeParse({ ...base, threshold: "108" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["threshold"]);
  });
  it("allows large rupee amounts for grand total rules", () => {
    expect(approvalRuleSchema.safeParse({ ...base, conditionType: "grand_total_above", threshold: "500000" }).success).toBe(true);
  });
});
