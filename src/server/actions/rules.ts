"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { approvalRuleSchema, pricingRuleSchema } from "@/lib/validation/rules";
import { authorize } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { fromDbError, UserFacingError } from "@/server/errors";
import { logActivity } from "@/server/services/activity";
import { formToObject, runAction } from "./run";

async function requireFeature(org: string, feature: string, message: string) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("org_has_feature", { p_org: org, p_feature: feature });
  if (data !== true) throw new UserFacingError(message, "plan_limit");
  return supabase;
}

export async function saveApprovalRule(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(approvalRuleSchema, formToObject(formData), async (r) => {
    const { user, membership } = await authorize("approval_rules.manage");
    const org = membership.organizationId;
    const supabase = await requireFeature(org, "approvals", "Approval workflows are part of the Professional plan.");
    const row = { name: r.name, condition_type: r.conditionType, threshold: r.threshold, level: r.level, approver_role: r.approverRole, mode: r.mode, is_active: r.isActive };
    const { data, error } = r.id
      ? await supabase.from("approval_rules").update(row).eq("organization_id", org).eq("id", r.id).select("id").maybeSingle()
      : await supabase.from("approval_rules").insert({ ...row, organization_id: org }).select("id").single();
    if (error) throw fromDbError(error, "We couldn't save the rule.");
    if (!data) throw new UserFacingError("Rule not found.", "not_found");
    await logActivity({ organizationId: org, actorId: user.id, entityType: "approval_rule", entityId: data.id, action: r.id ? "updated" : "created", metadata: { name: r.name } });
    revalidatePath("/settings/approvals");
    return { ok: true, data: undefined, message: "Rule saved." };
  });
}

export async function deleteApprovalRule(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.uuid() }), formToObject(formData), async ({ id }) => {
    const { user, membership } = await authorize("approval_rules.manage");
    const supabase = await createClient();
    const { error } = await supabase.from("approval_rules").delete().eq("organization_id", membership.organizationId).eq("id", id);
    if (error) throw fromDbError(error, "We couldn't delete the rule.");
    await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "approval_rule", entityId: id, action: "deleted" });
    revalidatePath("/settings/approvals");
    return { ok: true, data: undefined };
  });
}

export async function savePricingRule(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(pricingRuleSchema, formToObject(formData), async (r) => {
    const { user, membership } = await authorize("pricing_rules.manage");
    const org = membership.organizationId;
    const supabase = await requireFeature(org, "advanced_pricing", "Pricing rules are part of the Professional plan.");
    const row = {
      name: r.name, scope: r.scope,
      category_id: r.scope === "category" ? r.categoryId : null,
      product_id: r.scope === "product" ? r.productId : null,
      customer_id: r.scope === "customer" ? r.customerId : null,
      min_quantity: r.minQuantity, discount_type: r.discountType, discount_value: r.discountValue, priority: r.priority, stackable: r.stackable,
      starts_at: r.startsAt ? `${r.startsAt}T00:00:00+05:30` : null,
      ends_at: r.endsAt ? `${r.endsAt}T23:59:59+05:30` : null,
      is_active: r.isActive,
    };
    const { data, error } = r.id
      ? await supabase.from("pricing_rules").update(row).eq("organization_id", org).eq("id", r.id).select("id").maybeSingle()
      : await supabase.from("pricing_rules").insert({ ...row, organization_id: org }).select("id").single();
    if (error) throw fromDbError(error, "We couldn't save the rule.");
    if (!data) throw new UserFacingError("Rule not found.", "not_found");
    await logActivity({ organizationId: org, actorId: user.id, entityType: "pricing_rule", entityId: data.id, action: r.id ? "updated" : "created", metadata: { name: r.name } });
    revalidatePath("/settings/pricing");
    return { ok: true, data: undefined, message: "Rule saved." };
  });
}

export async function deletePricingRule(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.uuid() }), formToObject(formData), async ({ id }) => {
    const { user, membership } = await authorize("pricing_rules.manage");
    const supabase = await createClient();
    const { error } = await supabase.from("pricing_rules").delete().eq("organization_id", membership.organizationId).eq("id", id);
    if (error) throw fromDbError(error, "We couldn't delete the rule.");
    await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "pricing_rule", entityId: id, action: "deleted" });
    revalidatePath("/settings/pricing");
    return { ok: true, data: undefined };
  });
}
