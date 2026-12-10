"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { ALL_FEATURE_KEYS, PLAN_LIMITS } from "@/lib/plans";
import { announcementSchema, orgStatusSchema, orgSubscriptionSchema, planSchema } from "@/lib/validation/admin";
import { authorizePlatformAdmin } from "@/server/auth/platform-admin";
import { createAdminClient } from "@/server/db/admin";
import { createClient } from "@/server/db/server";
import { fromDbError, UserFacingError } from "@/server/errors";
import { logActivity } from "@/server/services/activity";
import { formToObject, runAction } from "./run";

/*
 * Super admin actions. Every one checks platform_admins first. Plans,
 * subscriptions and announcements are written with the admin's own client,
 * so the database's platform-admin policies check it again. Organization
 * status needs the server role (members can't change it), and is logged.
 */

const istTimestamp = (local: string | null) => (local ? `${local}:00+05:30` : null);

export async function savePlan(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(planSchema, formToObject(formData), async (input) => {
    const user = await authorizePlatformAdmin();
    const raw = input as Record<string, unknown>;
    const limits = Object.fromEntries(PLAN_LIMITS.map((l) => [l.key, raw[`limit_${l.key}`] ?? null]).filter(([, v]) => v !== null));
    const features = Object.fromEntries(ALL_FEATURE_KEYS.map((k) => [k, Boolean(raw[`feature_${k}`])]));
    const row = {
      code: input.code, name: input.name, description: input.description,
      price_monthly: input.priceMonthly, price_yearly: input.priceYearly, trial_days: input.trialDays, sort_order: input.sortOrder,
      razorpay_plan_id_monthly: input.razorpayPlanIdMonthly, razorpay_plan_id_yearly: input.razorpayPlanIdYearly,
      is_public: input.isPublic, limits, features,
    };
    const supabase = await createClient();
    let id = input.id;
    if (id) {
      const { data: current } = await supabase.from("subscription_plans").select("archived_at").eq("id", id).single();
      const archived_at = input.archived ? (current?.archived_at ?? new Date().toISOString()) : null;
      const { data, error } = await supabase.from("subscription_plans").update({ ...row, archived_at }).eq("id", id).select("id").maybeSingle();
      if (error) throw fromDbError(error, "We couldn't save the plan.");
      if (!data) throw new UserFacingError("Plan not found.", "not_found");
    } else {
      const { data, error } = await supabase.from("subscription_plans").insert(row).select("id").single();
      if (error) throw fromDbError(error, "We couldn't create the plan.");
      id = data.id;
    }
    await logActivity({ organizationId: null, actorId: user.id, actorType: "platform_admin", entityType: "plan", entityId: id, action: input.id ? "updated" : "created", metadata: { code: input.code, price_monthly: input.priceMonthly, price_yearly: input.priceYearly } });
    revalidatePath("/admin/plans");
    return { ok: true, data: undefined, message: "Plan saved." };
  });
}

export async function setOrganizationStatus(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(orgStatusSchema, formToObject(formData), async ({ organizationId, status, reason }) => {
    const user = await authorizePlatformAdmin();
    const { data, error } = await createAdminClient().from("organizations")
      .update({ status, suspended_reason: status === "suspended" ? reason : null })
      .eq("id", organizationId).is("deleted_at", null).select("id").maybeSingle();
    if (error) throw fromDbError(error, "We couldn't update the organization.");
    if (!data) throw new UserFacingError("Organization not found.", "not_found");
    await logActivity({ organizationId, actorId: user.id, actorType: "platform_admin", entityType: "organization", entityId: organizationId, action: status === "suspended" ? "suspended" : "reactivated", metadata: reason ? { reason } : {} });
    revalidatePath(`/admin/organizations/${organizationId}`);
    revalidatePath("/admin/organizations");
    return { ok: true, data: undefined, message: status === "suspended" ? "Organization suspended. Its members can no longer open it." : "Organization reactivated." };
  });
}

export async function updateOrganizationSubscription(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(orgSubscriptionSchema, formToObject(formData), async (input) => {
    const user = await authorizePlatformAdmin();
    const supabase = await createClient();
    const { data, error } = await supabase.from("organization_subscriptions").update({
      plan_id: input.planId,
      status: input.status,
      trial_ends_at: input.trialEndsAt ? `${input.trialEndsAt}T23:59:59+05:30` : null,
      current_period_end: input.periodEnd ? `${input.periodEnd}T23:59:59+05:30` : null,
      pending_plan_id: null, pending_billing_cycle: null,
    }).eq("organization_id", input.organizationId).select("id").maybeSingle();
    if (error) throw fromDbError(error, "We couldn't update the subscription.");
    if (!data) throw new UserFacingError("Subscription not found.", "not_found");
    await logActivity({ organizationId: input.organizationId, actorId: user.id, actorType: "platform_admin", entityType: "organization", entityId: input.organizationId, action: "plan_changed", metadata: { plan_id: input.planId, status: input.status, trial_ends_at: input.trialEndsAt, by: "platform_admin" } });
    revalidatePath(`/admin/organizations/${input.organizationId}`);
    return { ok: true, data: undefined, message: "Subscription updated." };
  });
}

export async function createAnnouncement(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(announcementSchema, formToObject(formData), async (input) => {
    const user = await authorizePlatformAdmin();
    const { data, error } = await (await createClient()).from("platform_announcements").insert({
      title: input.title, body: input.body, level: input.level, created_by: user.id,
      ...(input.startsAt ? { starts_at: istTimestamp(input.startsAt) } : {}),
      ends_at: istTimestamp(input.endsAt),
    }).select("id").single();
    if (error) throw fromDbError(error, "We couldn't publish the announcement.");
    await logActivity({ organizationId: null, actorId: user.id, actorType: "platform_admin", entityType: "announcement", entityId: data.id, action: "created", metadata: { title: input.title } });
    revalidatePath("/admin/announcements");
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Announcement published." };
  });
}

export async function endAnnouncement(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.uuid() }), formToObject(formData), async ({ id }) => {
    const user = await authorizePlatformAdmin();
    const { error } = await (await createClient()).from("platform_announcements").delete().eq("id", id);
    if (error) throw fromDbError(error, "We couldn't remove the announcement.");
    await logActivity({ organizationId: null, actorId: user.id, actorType: "platform_admin", entityType: "announcement", entityId: id, action: "deleted" });
    revalidatePath("/admin/announcements");
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  });
}
