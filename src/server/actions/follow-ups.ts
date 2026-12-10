"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { can } from "@/lib/permissions";
import { completeFollowUpSchema, followUpSchema } from "@/lib/validation/follow-up";
import { authorize } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { fromDbError, UserFacingError } from "@/server/errors";
import { logActivity } from "@/server/services/activity";
import { formToObject, runAction } from "./run";

export async function createFollowUp(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(followUpSchema, formToObject(formData), async (input) => {
    const { user, membership } = await authorize();
    const org = membership.organizationId;
    const supabase = await createClient();
    let customerId = input.customerId;
    // A follow-up on a quotation belongs to that quotation's customer. RLS checks the caller can see it.
    if (input.quotationId) {
      const { data: q } = await supabase.from("quotations").select("customer_id").eq("organization_id", org).eq("id", input.quotationId).maybeSingle();
      if (!q) throw new UserFacingError("Quotation not found.", "not_found");
      customerId = q.customer_id;
    } else if (customerId) {
      const { data: c } = await supabase.from("customers").select("id").eq("organization_id", org).eq("id", customerId).maybeSingle();
      if (!c) throw new UserFacingError("Customer not found.", "not_found");
    }
    const assignedTo = can(membership.role, "customers.view_all") && input.assignedTo ? input.assignedTo : user.id;
    const { data, error } = await supabase
      .from("follow_ups")
      .insert({ organization_id: org, quotation_id: input.quotationId, customer_id: customerId, assigned_to: assignedTo, type: input.type, due_at: `${input.dueAt}:00+05:30`, notes: input.notes, created_by: user.id })
      .select("id")
      .single();
    if (error) throw fromDbError(error, "We couldn't save the follow-up.");
    await logActivity({ organizationId: org, actorId: user.id, entityType: "follow_up", entityId: data.id, action: "created", metadata: { quotation_id: input.quotationId, customer_id: customerId, due_at: input.dueAt } });
    revalidatePath("/follow-ups");
    if (input.quotationId) revalidatePath(`/quotations/${input.quotationId}`);
    if (customerId) revalidatePath(`/customers/${customerId}`);
    revalidatePath("/dashboard");
    return { ok: true, data: undefined, message: "Follow-up scheduled." };
  });
}

export async function closeFollowUp(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(completeFollowUpSchema, formToObject(formData), async ({ id, outcome, status }) => {
    const { user, membership } = await authorize();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("follow_ups")
      .update({ status, outcome, completed_at: status === "done" ? new Date().toISOString() : null })
      .eq("organization_id", membership.organizationId)
      .eq("id", id)
      .eq("status", "pending")
      .select("id, quotation_id, customer_id")
      .maybeSingle();
    if (error) throw fromDbError(error, "We couldn't update the follow-up.");
    if (!data) throw new UserFacingError("Follow-up not found, already closed, or not assigned to you.", "not_found");
    await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "follow_up", entityId: id, action: status === "done" ? "completed" : "cancelled", metadata: outcome ? { reason: outcome } : {} });
    revalidatePath("/follow-ups");
    if (data.quotation_id) revalidatePath(`/quotations/${data.quotation_id}`);
    if (data.customer_id) revalidatePath(`/customers/${data.customer_id}`);
    revalidatePath("/dashboard");
    return { ok: true, data: undefined };
  });
}
