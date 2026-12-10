import { z } from "zod";
import { optionalText } from "./common";

export const PAYMENT_MODES = [
  { value: "upi", label: "UPI" },
  { value: "bank_transfer", label: "Bank transfer (NEFT/RTGS/IMPS)" },
  { value: "cash", label: "Cash" },
  { value: "cheque", label: "Cheque" },
  { value: "card", label: "Card (at your counter)" },
  { value: "other", label: "Other" },
] as const;

export const PAYMENT_MODE_LABELS: Record<string, string> = {
  ...Object.fromEntries(PAYMENT_MODES.map((m) => [m.value, m.label])),
  razorpay: "Razorpay (online)",
};

// Rupees with up to 2 decimals. The database re-checks it against the balance.
const amount = z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter an amount like 25000 or 25000.50").refine((v) => Number(v) > 0, "Amount must be more than zero");

export const paymentSchema = z.object({
  quotationId: z.uuid(),
  amount,
  mode: z.enum(["upi", "bank_transfer", "cash", "cheque", "card", "other"]),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the payment date"),
  reference: optionalText(120),
  notes: optionalText(2000),
});

export const paymentLinkSchema = z.object({ quotationId: z.uuid(), amount });

export const voidPaymentSchema = z.object({ id: z.uuid(), reason: z.string().trim().min(3, "Give a reason (at least 3 characters)").max(500) });
