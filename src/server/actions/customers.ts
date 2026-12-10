"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/lib/action-result";
import { can } from "@/lib/permissions";
import { customerSchema, toAddresses } from "@/lib/validation/customer";
import { createClient } from "@/server/db/server";
import { authorize } from "@/server/auth/session";
import { fromDbError, UserFacingError } from "@/server/errors";
import { logActivity } from "@/server/services/activity";
import { formToObject, runAction } from "./run";

/** Builds the row from validated input; sales executives always own their customers. */
async function toRow(input: z.infer<typeof customerSchema>, ctx: Awaited<ReturnType<typeof authorize>>) {
  const { billing, shipping } = toAddresses(input);
  let assignedTo = input.assignedTo;
  if (!can(ctx.membership.role, "customers.view_all")) {
    assignedTo = ctx.user.id;
  } else if (assignedTo) {
    // Must be an active member of this organization (the database also enforces this).
    const supabase = await createClient();
    const { data } = await supabase.from("organization_members").select("user_id").eq("organization_id", ctx.membership.organizationId).eq("user_id", assignedTo).eq("status", "active").maybeSingle();
    if (!data) throw new UserFacingError("Choose an active team member to assign.");
  }
  return {
    type: input.type,
    name: input.name,
    company_name: input.companyName,
    email: input.email,
    phone: input.phone,
    gstin: input.gstin,
    state_code: billing.state_code,
    billing_address: billing,
    shipping_address: shipping,
    notes: input.notes,
    assigned_to: assignedTo,
    status: input.status,
  };
}

export async function createCustomer(_prev: FormState, formData: FormData) {
  return runAction(customerSchema, formToObject(formData), async (input) => {
    const ctx = await authorize("customers.create");
    const supabase = await createClient();
    const row = await toRow(input, ctx);
    const { data, error } = await supabase
      .from("customers")
      .insert({ ...row, organization_id: ctx.membership.organizationId, created_by: ctx.user.id })
      .select("id")
      .single();
    if (error) throw fromDbError(error, "We couldn't save the customer.");
    await logActivity({ organizationId: ctx.membership.organizationId, actorId: ctx.user.id, entityType: "customer", entityId: data.id, action: "created", metadata: { name: input.name } });
    revalidatePath("/customers");
    redirect(`/customers/${data.id}`);
  });
}

export async function updateCustomer(_prev: FormState, formData: FormData) {
  const schema = z.object({ id: z.uuid() }).and(customerSchema);
  return runAction(schema, formToObject(formData), async (input) => {
    const ctx = await authorize("customers.create");
    const supabase = await createClient();
    const row = await toRow(input, ctx);
    const { data, error } = await supabase
      .from("customers")
      .update(row)
      .eq("id", input.id)
      .eq("organization_id", ctx.membership.organizationId)
      .select("id")
      .maybeSingle();
    if (error) throw fromDbError(error, "We couldn't save the customer.");
    if (!data) throw new UserFacingError("Customer not found, or you don't have access to it.", "not_found");
    await logActivity({ organizationId: ctx.membership.organizationId, actorId: ctx.user.id, entityType: "customer", entityId: input.id, action: "updated" });
    revalidatePath(`/customers/${input.id}`);
    revalidatePath("/customers");
    redirect(`/customers/${input.id}`);
  });
}

export async function setCustomerArchived(_prev: FormState, formData: FormData) {
  const schema = z.object({ id: z.uuid(), archived: z.enum(["true", "false"]) });
  return runAction(schema, formToObject(formData), async ({ id, archived }) => {
    const ctx = await authorize("customers.create");
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("customers")
      .update({ deleted_at: archived === "true" ? new Date().toISOString() : null })
      .eq("id", id)
      .eq("organization_id", ctx.membership.organizationId)
      .select("id")
      .maybeSingle();
    if (error) throw fromDbError(error);
    if (!data) throw new UserFacingError("Customer not found, or you don't have access to it.", "not_found");
    await logActivity({ organizationId: ctx.membership.organizationId, actorId: ctx.user.id, entityType: "customer", entityId: id, action: archived === "true" ? "archived" : "restored" });
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    return { ok: true as const, data: undefined, message: archived === "true" ? "Customer archived." : "Customer restored." };
  });
}
