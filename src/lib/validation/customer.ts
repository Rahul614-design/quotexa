import { z } from "zod";
import { INDIAN_STATES } from "@/lib/india";
import { optionalEmail, optionalGstin, optionalPhone, optionalText } from "./common";

const stateCodes = INDIAN_STATES.map((s) => s.code) as [string, ...string[]];
const optionalState = z
  .union([z.enum(stateCodes), z.literal("")])
  .optional()
  .transform((v) => (v ? v : null));

const pin = optionalText(6).refine((v) => v === null || /^[0-9]{6}$/.test(v), "Enter a 6-digit PIN code");
export const customerSchema = z
  .object({
    type: z.enum(["individual", "business"]),
    name: z.string().trim().min(1, "Enter the customer's name").max(160),
    companyName: optionalText(160),
    email: optionalEmail,
    phone: optionalPhone,
    gstin: optionalGstin,
    notes: optionalText(5000),
    assignedTo: z.union([z.uuid(), z.literal("")]).optional().transform((v) => (v ? v : null)),
    status: z.enum(["active", "inactive"]).default("active"),
    sameAsBilling: z.literal("on").optional(),
    billingLine1: optionalText(200),
    billingLine2: optionalText(200),
    billingCity: optionalText(80),
    billingState: optionalState,
    billingPostal: pin,
    shippingLine1: optionalText(200),
    shippingLine2: optionalText(200),
    shippingCity: optionalText(80),
    shippingState: optionalState,
    shippingPostal: pin,
  })
  .refine((d) => !d.gstin || !d.billingState || d.gstin.slice(0, 2) === d.billingState, {
    path: ["gstin"],
    message: "The first two digits of the GSTIN must match the billing state",
  });

export type CustomerInput = z.infer<typeof customerSchema>;

export type Address = { line1: string | null; line2: string | null; city: string | null; state_code: string | null; postal_code: string | null };

export function toAddresses(d: CustomerInput) {
  const billing: Address = { line1: d.billingLine1, line2: d.billingLine2, city: d.billingCity, state_code: d.billingState, postal_code: d.billingPostal };
  const shipping: Address = d.sameAsBilling
    ? billing
    : { line1: d.shippingLine1, line2: d.shippingLine2, city: d.shippingCity, state_code: d.shippingState, postal_code: d.shippingPostal };
  return { billing, shipping };
}

export function formatAddress(a: Partial<Address> | null | undefined, stateName?: (c: string | null | undefined) => string | null) {
  if (!a) return "";
  return [a.line1, a.line2, a.city, stateName ? stateName(a.state_code) : a.state_code, a.postal_code].filter(Boolean).join(", ");
}
