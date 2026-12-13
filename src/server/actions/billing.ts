"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { authorize } from "@/server/auth/session";
import { createAdminClient } from "@/server/db/admin";
import { fromDbError, UserFacingError } from "@/server/errors";
import { cancelSubscription, createSubscription, ensurePlan, isRazorpayConfigured, toPaise } from "@/server/integrations/razorpay";
import { logActivity } from "@/server/services/activity";
import { formToObject, runAction } from "./run";

const chooseSchema = z.object({ planId: z.uuid(), cycle: z.enum(["monthly", "yearly"]) });

/** Owner picks a plan. Free plans switch now; paid plans go to Razorpay checkout and switch when Razorpay confirms payment. */
export async function choosePlan(_prev: unknown, formData: FormData): Promise<ActionResult<{ checkoutUrl: string | null }>> {
  return runAction<typeof chooseSchema, { checkoutUrl: string | null }>(chooseSchema, formToObject(formData), async ({ planId, cycle }) => {
    const ctx = await authorize("org.billing");
    const org = ctx.membership.organizationId;
    const admin = createAdminClient();
    const { data: plan } = await admin.from("subscription_plans").select("id, name, price_monthly, price_yearly, razorpay_plan_id_monthly, razorpay_plan_id_yearly").eq("id", planId).eq("is_public", true).is("archived_at", null).maybeSingle();
    if (!plan) throw new UserFacingError("That plan is not available.", "not_found");
    const price = Number(cycle === "yearly" ? plan.price_yearly : plan.price_monthly);

    if (price === 0) {
      const { error } = await admin.rpc("choose_free_plan", { p_org: org, p_actor: ctx.user.id, p_plan: planId, p_cycle: cycle });
      if (error) throw fromDbError(error, "We couldn't change your plan.");
      await logActivity({ organizationId: org, actorId: ctx.user.id, entityType: "organization", entityId: org, action: "plan_changed", metadata: { plan: plan.name, cycle } });
      revalidatePath("/", "layout");
      return { ok: true, data: { checkoutUrl: null }, message: `You're now on the ${plan.name} plan.` };
    }

    if (!isRazorpayConfigured()) throw new UserFacingError("Online payment for plans is not set up yet. Please contact support to upgrade.");
    const yearly = cycle === "yearly";
    const column = yearly ? "razorpay_plan_id_yearly" : "razorpay_plan_id_monthly";
    const rzp = await ensurePlan({ savedId: plan[column], name: plan.name, yearly, amountPaise: toPaise(String(yearly ? plan.price_yearly : plan.price_monthly)), quotexaPlanId: plan.id });
    if (rzp.created) {
      const { error: saveError } = await admin.from("subscription_plans").update({ [column]: rzp.id }).eq("id", plan.id);
      if (saveError) console.error("[razorpay] could not save new plan id", plan.id, rzp.id, saveError.message);
    }
    const razorpayPlanId = rzp.id;
    const subscription = await createSubscription({ razorpayPlanId, yearly, organizationId: org, planId });
    const { error } = await admin.rpc("start_paid_plan", { p_org: org, p_plan: planId, p_cycle: cycle, p_subscription_id: subscription.id, p_url: subscription.short_url });
    if (error) {
      await cancelSubscription(subscription.id, false).catch((e) => console.error("[razorpay] could not cancel orphan subscription", subscription.id, e));
      throw fromDbError(error, "We couldn't start the upgrade.");
    }
    await logActivity({ organizationId: org, actorId: ctx.user.id, entityType: "organization", entityId: org, action: "checkout_started", metadata: { plan: plan.name, cycle, subscription_id: subscription.id } });
    revalidatePath("/settings/billing");
    return { ok: true, data: { checkoutUrl: subscription.short_url } };
  });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- form action signature
export async function cancelPlan(_prev: unknown, _formData: FormData): Promise<ActionResult> {
  return runAction(z.object({}), {}, async () => {
    const ctx = await authorize("org.billing");
    const org = ctx.membership.organizationId;
    const admin = createAdminClient();
    const { data: sub } = await admin.from("organization_subscriptions").select("razorpay_subscription_id, status").eq("organization_id", org).single();
    if (!sub?.razorpay_subscription_id || sub.status !== "active") throw new UserFacingError("There is no paid subscription to cancel.");
    await cancelSubscription(sub.razorpay_subscription_id, true);
    const { error } = await admin.from("organization_subscriptions").update({ cancel_at_period_end: true }).eq("organization_id", org);
    if (error) throw fromDbError(error);
    await logActivity({ organizationId: org, actorId: ctx.user.id, entityType: "organization", entityId: org, action: "cancel_requested" });
    revalidatePath("/settings/billing");
    return { ok: true, data: undefined, message: "Your plan will end at the end of the current billing period." };
  });
}
