"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { addDays, localDate } from "@/lib/dates";
import type { PricingResult } from "@/lib/pricing/engine";
import { quotationSchema } from "@/lib/validation/quotation";
import { authorize } from "@/server/auth/session";
import { createAdminClient } from "@/server/db/admin";
import { createClient } from "@/server/db/server";
import { fromDbError, UserFacingError } from "@/server/errors";
import { logActivity } from "@/server/services/activity";
import { loadEditableQuotation, persistQuotation, priceInput, quotationToInput } from "@/server/services/quotations";
import { formToObject, runAction } from "./run";

const jsonPayload = z.string().max(2_000_000).transform((s, ctx) => {
  try {
    return JSON.parse(s) as unknown;
  } catch {
    ctx.addIssue({ code: "custom", message: "Invalid data" });
    return z.NEVER;
  }
});

export type PreviewResult = ActionResult<{ result: PricingResult; isInterState: boolean; placeOfSupply: string | null }>;

/** Prices the builder's current state on the server (nothing is saved). */
export async function previewQuotation(payload: string): Promise<PreviewResult> {
  return runAction(jsonPayload.pipe(quotationSchema), payload, async (input) => {
    const ctx = await authorize("quotations.create");
    const priced = await priceInput(input, ctx);
    return { ok: true, data: { result: priced.result, isInterState: priced.isInterState, placeOfSupply: priced.placeOfSupply } };
  });
}

export async function saveQuotation(payload: string): Promise<ActionResult<{ id: string }>> {
  return runAction(jsonPayload.pipe(quotationSchema), payload, async (input) => {
    const ctx = await authorize("quotations.create");
    const before = input.id ? await loadEditableQuotation(input.id, ctx) : null;
    const priced = await priceInput(input, ctx);
    const saved = await persistQuotation(priced, ctx);
    await logActivity({
      organizationId: ctx.membership.organizationId,
      actorId: ctx.user.id,
      entityType: "quotation",
      entityId: saved.id,
      action: before ? "updated" : "created",
      metadata: { number: saved.number, grand_total: priced.result.grandTotal, version: saved.version, ...(before && before.status !== "draft" ? { reopened_from: before.status } : {}) },
    });
    revalidatePath("/quotations");
    revalidatePath(`/quotations/${saved.id}`);
    revalidatePath("/dashboard");
    return { ok: true, data: { id: saved.id }, message: `Saved ${saved.number}` };
  });
}

const transitionSchema = z.object({
  id: z.uuid(),
  to: z.enum(["sent", "accepted", "rejected", "cancelled"]),
  reason: z.string().trim().max(1000).optional().transform((v) => v || null),
});

/** Manual status changes by staff, e.g. "mark as sent" or "customer accepted by phone". */
export async function changeQuotationStatus(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(transitionSchema, formToObject(formData), async ({ id, to, reason }) => {
    const ctx = await authorize("quotations.create");
    const q = await loadEditableQuotation(id, ctx);
    const { error } = await createAdminClient().rpc("transition_quotation", { p_org: ctx.membership.organizationId, p_id: id, p_actor: ctx.user.id, p_to: to, p_reason: reason });
    if (error) throw fromDbError(error, "We couldn't update the quotation.");
    await logActivity({ organizationId: ctx.membership.organizationId, actorId: ctx.user.id, entityType: "quotation", entityId: id, action: to, metadata: { number: q.number, from: q.status, by: "staff", ...(reason ? { reason } : {}) } });
    revalidatePath(`/quotations/${id}`);
    revalidatePath("/quotations");
    revalidatePath("/dashboard");
    return { ok: true, data: undefined };
  });
}

export async function deleteDraftQuotation(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.uuid() }), formToObject(formData), async ({ id }) => {
    const ctx = await authorize("quotations.create");
    const q = await loadEditableQuotation(id, ctx);
    if (q.status !== "draft") throw new UserFacingError("Only drafts can be deleted. Cancel the quotation instead.");
    const { data, error } = await createAdminClient()
      .from("quotations")
      .update({ deleted_at: new Date().toISOString() })
      .eq("organization_id", ctx.membership.organizationId)
      .eq("id", id)
      .eq("status", "draft")
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw fromDbError(error, "We couldn't delete the draft.");
    if (!data) throw new UserFacingError("This quotation is no longer a draft.");
    await logActivity({ organizationId: ctx.membership.organizationId, actorId: ctx.user.id, entityType: "quotation", entityId: id, action: "deleted", metadata: { number: q.number } });
    revalidatePath("/quotations");
    revalidatePath("/dashboard");
    redirect("/quotations?deleted=1");
  });
}

/** Copies a quotation into a new draft, re-priced from the current catalogue. */
export async function duplicateQuotation(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.uuid() }), formToObject(formData), async ({ id }) => {
    const ctx = await authorize("quotations.create");
    const source = await quotationToInput(id, ctx.membership.organizationId);
    if (!source) throw new UserFacingError("Quotation not found, or you don't have access to it.", "not_found");
    const supabase = await createClient();
    const { data: settings } = await supabase.from("organization_settings").select("default_validity_days").eq("organization_id", ctx.membership.organizationId).single();
    const today = localDate(new Date());
    const input = quotationSchema.parse({
      ...source.input,
      id: null,
      lockVersion: null,
      ownerId: ctx.user.id,
      quoteDate: today,
      validUntil: addDays(today, settings?.default_validity_days ?? 15),
      placeOfSupply: source.input.placeOfSupply || null,
    });
    const priced = await priceInput(input, ctx);
    const saved = await persistQuotation(priced, ctx, { duplicatedFrom: id });
    await logActivity({ organizationId: ctx.membership.organizationId, actorId: ctx.user.id, entityType: "quotation", entityId: saved.id, action: "duplicated", metadata: { number: saved.number, from: source.quotation.number } });
    revalidatePath("/quotations");
    redirect(`/quotations/${saved.id}/edit?duplicated=1`);
  });
}
