import { z } from "zod";
import { optionalText } from "./common";

/** Money as exact decimal text, e.g. "12500.50". */
export const moneyText = z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter an amount like 12500 or 12500.50");
const optionalMoney = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{1,12}(\.\d{1,2})?$/.test(v), "Enter an amount like 12500 or 12500.50");

export const taxRate = z.string().trim().regex(/^\d{1,2}(\.\d{1,3})?$|^100$/, "Enter a GST rate between 0 and 100");

/** Attributes come from the form as a JSON list of {key, value} pairs. */
const attributesField = z
  .string()
  .optional()
  .transform((s, ctx) => {
    if (!s) return {} as Record<string, string>;
    try {
      const arr = JSON.parse(s) as { key: string; value: string }[];
      if (!Array.isArray(arr)) throw new Error();
      const out: Record<string, string> = {};
      for (const { key, value } of arr.slice(0, 30)) {
        const k = String(key ?? "").trim().slice(0, 60);
        const v = String(value ?? "").trim().slice(0, 200);
        if (k) out[k] = v;
      }
      return out;
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid attributes" });
      return z.NEVER;
    }
  });

const uuidOrEmpty = z.union([z.uuid(), z.literal("")]).optional().transform((v) => (v ? v : null));

export const productSchema = z.object({
  kind: z.enum(["product", "service", "charge"]),
  name: z.string().trim().min(1, "Enter a name").max(200),
  sku: optionalText(60),
  description: optionalText(5000),
  unit: z.string().trim().min(1, "Enter a unit").max(20),
  hsnSac: optionalText(8).refine((v) => v === null || /^[0-9]{4,8}$/.test(v), "HSN/SAC is 4 to 8 digits"),
  categoryId: uuidOrEmpty,
  costPrice: optionalMoney,
  sellingPrice: moneyText,
  taxRate,
  isActive: z.literal("on").optional().transform((v) => v === "on"),
  isOptional: z.literal("on").optional().transform((v) => v === "on"),
  attributes: attributesField,
});

export const variantSchema = z.object({
  productId: z.uuid(),
  id: uuidOrEmpty,
  name: z.string().trim().min(1, "Enter a variant name").max(160),
  sku: optionalText(60),
  sellingPrice: optionalMoney,
  costPrice: optionalMoney,
  attributes: attributesField,
});

export const categorySchema = z.object({
  id: uuidOrEmpty,
  name: z.string().trim().min(1, "Enter a category name").max(120),
  parentId: uuidOrEmpty,
});
