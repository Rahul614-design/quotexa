import { z } from "zod";
import { isValidGstin } from "@/lib/india";

/** Empty form fields arrive as "", which we store as null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

export const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")).pipe(z.string().max(254));

export const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional()
  .transform((v) => v ?? null)
  .refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email address");

export const optionalPhone = optionalText(20).refine(
  (v) => v === null || /^\+?[0-9 ()-]{7,20}$/.test(v),
  "Enter a valid phone number, for example +91 98765 43210",
);

export const optionalGstin = z
  .string()
  .trim()
  .toUpperCase()
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional()
  .transform((v) => v ?? null)
  .refine((v) => v === null || isValidGstin(v), "This GSTIN doesn't look right. Check for typing mistakes.");

export const password = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use 72 characters or fewer")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/[0-9]/, "Include at least one number");

/** Only allow same-site relative paths for post-login redirects. */
export const safeNextPath = z
  .string()
  .optional()
  .transform((v) => (v && /^\/(?!\/)[^\s\\]*$/.test(v) ? v : null));
