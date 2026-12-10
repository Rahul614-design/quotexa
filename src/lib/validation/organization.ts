import { z } from "zod";
import { BUSINESS_CATEGORIES, COMMON_UNITS, GST_RATES, INDIAN_STATES } from "@/lib/india";
import { email, optionalEmail, optionalGstin, optionalPhone, optionalText } from "./common";
import { ORG_ROLES } from "@/lib/permissions";

export const businessDetailsSchema = z.object({
  name: z.string().trim().min(2, "Enter your business name").max(120),
  legalName: optionalText(160),
  email: optionalEmail,
  phone: optionalPhone,
  website: optionalText(200).refine((v) => v === null || /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(v), "Enter a valid website"),
});

const stateCodes = INDIAN_STATES.map((s) => s.code) as [string, ...string[]];

export const addressSchema = z
  .object({
    addressLine1: z.string().trim().min(3, "Enter the street address").max(200),
    addressLine2: optionalText(200),
    city: z.string().trim().min(2, "Enter the city").max(80),
    stateCode: z.enum(stateCodes, { error: "Choose a state" }),
    postalCode: z.string().trim().regex(/^[0-9]{6}$/, "Enter a 6-digit PIN code"),
    gstin: optionalGstin,
    pan: optionalText(10)
      .transform((v) => v?.toUpperCase() ?? null)
      .refine((v) => v === null || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v), "Enter a valid PAN, for example ABCDE1234F"),
  })
  .refine((d) => !d.gstin || d.gstin.slice(0, 2) === d.stateCode, {
    path: ["gstin"],
    message: "The first two digits of the GSTIN must match the state",
  })
  .refine((d) => !d.gstin || !d.pan || d.gstin.slice(2, 12) === d.pan, {
    path: ["pan"],
    message: "PAN must match the PAN inside the GSTIN",
  });

const categoryValues = BUSINESS_CATEGORIES.map((c) => c.value) as [string, ...string[]];
export const categorySchema = z.object({ businessCategory: z.enum(categoryValues, { error: "Choose a category" }) });

/** Money arrives as text and stays text (no floating point), e.g. "12500.50". */
const money = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter an amount like 12500 or 12500.50");

export const initialProductSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(200),
  unit: z.enum(COMMON_UNITS),
  sellingPrice: money,
  taxRate: z.coerce.number().refine((n) => (GST_RATES as readonly number[]).includes(n), "Choose a GST rate"),
});

export const initialProductsSchema = z.object({
  products: z.array(initialProductSchema).max(10, "Add up to 10 products here; you can add more later"),
});

const invitableRoles = ORG_ROLES.filter((r) => r !== "owner") as [string, ...string[]];
export const inviteSchema = z.object({
  email,
  role: z.enum(invitableRoles, { error: "Choose a role" }),
});

export const inviteManySchema = z.object({ invites: z.array(inviteSchema).max(10) });

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
