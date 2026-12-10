import { z } from "zod";
import { ALL_FEATURE_KEYS, PLAN_LIMITS } from "@/lib/plans";
import { optionalText } from "./common";

const money = z.string().trim().regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter an amount like 999 or 999.00");
const limit = z.string().trim().regex(/^\d{0,9}$/, "Whole number, or blank for unlimited").transform((v) => (v === "" ? null : Number(v)));
const checkbox = z.union([z.literal("on"), z.literal("true")]).optional().transform((v) => Boolean(v));
const rzpPlan = z.string().trim().regex(/^(plan_[A-Za-z0-9]{6,30})?$/, "Razorpay plan ids look like plan_XXXXXXXX").transform((v) => v || null);

export const planSchema = z.object({
  id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  code: z.string().trim().regex(/^[a-z0-9_]{2,40}$/, "Lowercase letters, numbers and _ only"),
  name: z.string().trim().min(1).max(80),
  description: optionalText(500),
  priceMonthly: money,
  priceYearly: money,
  trialDays: z.coerce.number().int().min(0).max(365),
  sortOrder: z.coerce.number().int().min(0).max(1000),
  razorpayPlanIdMonthly: rzpPlan,
  razorpayPlanIdYearly: rzpPlan,
  isPublic: checkbox,
  archived: checkbox,
  ...Object.fromEntries(PLAN_LIMITS.map((l) => [`limit_${l.key}`, limit])),
  ...Object.fromEntries(ALL_FEATURE_KEYS.map((k) => [`feature_${k}`, checkbox])),
});

export const orgStatusSchema = z.object({
  organizationId: z.uuid(),
  status: z.enum(["active", "suspended"]),
  reason: optionalText(500),
}).refine((v) => v.status === "active" || (v.reason && v.reason.length >= 3), { path: ["reason"], message: "Give a reason for suspending" });

export const orgSubscriptionSchema = z.object({
  organizationId: z.uuid(),
  planId: z.uuid(),
  status: z.enum(["trialing", "active", "past_due", "cancelled", "expired"]),
  trialEndsAt: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")]).transform((v) => v || null),
  periodEnd: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")]).transform((v) => v || null),
});

export const announcementSchema = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(4000),
  level: z.enum(["info", "warning", "critical"]),
  startsAt: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/), z.literal("")]).transform((v) => v || null),
  endsAt: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/), z.literal("")]).transform((v) => v || null),
}).refine((v) => !v.endsAt || !v.startsAt || v.endsAt > v.startsAt, { path: ["endsAt"], message: "End must be after start" });
