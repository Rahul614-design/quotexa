import { z } from "zod";

const uuidOrEmpty = z.union([z.uuid(), z.literal("")]).optional().transform((v) => v || null);
const on = z.literal("on").optional().transform((v) => v === "on");

export const APPROVAL_CONDITIONS = [
  { value: "discount_percent_above", label: "Total discount is above (%)" },
  { value: "line_discount_percent_above", label: "Any line's discount is above (%)" },
  { value: "margin_percent_below", label: "Gross margin is below (%)" },
  { value: "grand_total_above", label: "Grand total is above (₹)" },
] as const;

export const approvalRuleSchema = z.object({
  id: uuidOrEmpty,
  name: z.string().trim().min(1, "Give the rule a name").max(120),
  conditionType: z.enum(["discount_percent_above", "margin_percent_below", "grand_total_above", "line_discount_percent_above"]),
  threshold: z.string().trim().regex(/^-?\d{1,12}(\.\d{1,3})?$/, "Enter a number"),
  level: z.coerce.number().int().min(1).max(10),
  approverRole: z.enum(["owner", "admin", "manager"]),
  mode: z.enum(["sequential", "parallel"]),
  isActive: on,
}).refine((d) => d.conditionType === "grand_total_above" || (Number(d.threshold) >= (d.conditionType === "margin_percent_below" ? -100 : 0) && Number(d.threshold) <= 100), {
  path: ["threshold"],
  message: "Enter a percentage between 0 and 100",
});

export const pricingRuleSchema = z
  .object({
    id: uuidOrEmpty,
    name: z.string().trim().min(1, "Give the rule a name").max(120),
    scope: z.enum(["all", "category", "product", "customer"]),
    categoryId: uuidOrEmpty,
    productId: uuidOrEmpty,
    customerId: uuidOrEmpty,
    minQuantity: z.string().trim().regex(/^(\d{1,10}(\.\d{1,3})?)?$/, "Enter a quantity").transform((v) => v || null),
    discountType: z.enum(["percent", "fixed"]),
    discountValue: z.string().trim().regex(/^\d{1,12}(\.\d{1,3})?$/, "Enter a discount"),
    priority: z.coerce.number().int().min(0).max(10000).default(100),
    stackable: on,
    startsAt: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).transform((v) => v || null),
    endsAt: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).transform((v) => v || null),
    isActive: on,
  })
  .refine((r) => r.discountType !== "percent" || Number(r.discountValue) <= 100, { path: ["discountValue"], message: "A percentage cannot be more than 100" })
  .refine((r) => r.scope !== "category" || r.categoryId, { path: ["categoryId"], message: "Choose a category" })
  .refine((r) => r.scope !== "product" || r.productId, { path: ["productId"], message: "Choose a product" })
  .refine((r) => r.scope !== "customer" || r.customerId, { path: ["customerId"], message: "Choose a customer" })
  .refine((r) => !r.startsAt || !r.endsAt || r.endsAt > r.startsAt, { path: ["endsAt"], message: "End must be after start" });
