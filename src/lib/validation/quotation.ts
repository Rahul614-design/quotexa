import { z } from "zod";
import { INDIAN_STATES } from "@/lib/india";
import { optionalText } from "./common";

/**
 * What the quotation builder sends. Prices for catalogue items are NOT taken
 * from here: the server reloads them from the catalogue. Only custom lines
 * (no product) carry a price typed by the user.
 */
const qty = z.string().trim().regex(/^\d{1,10}(\.\d{1,3})?$/, "Enter a quantity like 1, 2.5 or 0.125").refine((v) => Number(v) > 0, "Quantity must be more than zero");
const money = z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter an amount like 12500 or 12500.50");
const rate = z.string().trim().regex(/^(100|\d{1,2}(\.\d{1,3})?)$/, "Enter a GST rate between 0 and 100");
const discountValue = z.string().trim().regex(/^\d{1,12}(\.\d{1,3})?$/, "Enter a valid discount").or(z.literal("")).transform((v) => v || "0");
const discountType = z.enum(["percent", "fixed"]).nullable().optional().transform((v) => v ?? null);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date").refine((s) => !Number.isNaN(Date.parse(s)), "Choose a valid date");
const stateCodes = INDIAN_STATES.map((s) => s.code) as [string, ...string[]];

export const quotationItemSchema = z
  .object({
    productId: z.uuid().nullable().optional().transform((v) => v ?? null),
    variantId: z.uuid().nullable().optional().transform((v) => v ?? null),
    name: z.string().trim().min(1, "Enter the item name").max(200),
    description: optionalText(5000),
    unit: z.string().trim().min(1).max(20).default("nos"),
    hsnSac: optionalText(8).refine((v) => v === null || /^[0-9]{4,8}$/.test(v), "HSN/SAC is 4 to 8 digits"),
    quantity: qty,
    // Used only for custom lines (no productId).
    listPrice: money.optional(),
    taxRate: rate.optional(),
    isOptional: z.boolean().default(false),
    discountType,
    discountValue,
  })
  .refine((i) => i.discountType !== "percent" || Number(i.discountValue) <= 100, { path: ["discountValue"], message: "A percentage discount cannot be more than 100%" })
  .refine((i) => i.productId || (i.listPrice !== undefined && i.taxRate !== undefined), { path: ["listPrice"], message: "Enter a price and GST rate for custom items" });

export const quotationChargeSchema = z.object({
  kind: z.enum(["shipping", "installation", "packaging", "other"]),
  label: z.string().trim().min(1, "Enter a label").max(120),
  amount: money,
  taxRate: rate,
});

export const quotationSchema = z
  .object({
    id: z.uuid().nullable().optional().transform((v) => v ?? null),
    lockVersion: z.number().int().nonnegative().nullable().optional().transform((v) => v ?? null),
    customerId: z.uuid("Choose a customer"),
    ownerId: z.uuid().nullable().optional().transform((v) => v ?? null),
    title: z.string().trim().min(1, "Enter a title").max(200),
    manualNumber: optionalText(60),
    quoteDate: ymd,
    validUntil: ymd,
    placeOfSupply: z.union([z.enum(stateCodes), z.literal("")]).nullable().optional().transform((v) => v || null),
    pricesIncludeTax: z.boolean().default(false),
    discountType,
    discountValue,
    items: z.array(quotationItemSchema).min(1, "Add at least one item").max(500, "A quotation can have at most 500 lines"),
    charges: z.array(quotationChargeSchema).max(20).default([]),
    terms: optionalText(10000),
    paymentTerms: optionalText(4000),
    notes: optionalText(4000),
    internalNotes: optionalText(4000),
  })
  .refine((q) => q.validUntil >= q.quoteDate, { path: ["validUntil"], message: "Validity must be on or after the quotation date" })
  .refine((q) => q.discountType !== "percent" || Number(q.discountValue) <= 100, { path: ["discountValue"], message: "A percentage discount cannot be more than 100%" });

export type QuotationInput = z.infer<typeof quotationSchema>;
export type QuotationItemInput = z.infer<typeof quotationItemSchema>;
