import { z } from "zod";
import { optionalText } from "./common";

export const FOLLOW_UP_TYPES = [
  { value: "call", label: "Call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "Email" },
  { value: "meeting", label: "Meeting" },
  { value: "site_visit", label: "Site visit" },
  { value: "other", label: "Other" },
] as const;

const uuidOrEmpty = z.union([z.uuid(), z.literal("")]).optional().transform((v) => v || null);

export const followUpSchema = z
  .object({
    quotationId: uuidOrEmpty,
    customerId: uuidOrEmpty,
    assignedTo: uuidOrEmpty,
    type: z.enum(["call", "email", "whatsapp", "meeting", "site_visit", "other"]),
    // datetime-local input value, in India time
    dueAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a date and time"),
    notes: optionalText(4000),
  })
  .refine((f) => f.quotationId || f.customerId, { path: ["customerId"], message: "Choose a customer or quotation" });

export const completeFollowUpSchema = z.object({
  id: z.uuid(),
  outcome: optionalText(2000),
  status: z.enum(["done", "cancelled"]).default("done"),
});
