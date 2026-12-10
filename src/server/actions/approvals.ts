"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { authorize } from "@/server/auth/session";
import { createAdminClient } from "@/server/db/admin";
import { fromDbError } from "@/server/errors";
import { logActivity } from "@/server/services/activity";
import { loadEditableQuotation } from "@/server/services/quotations";
import { formToObject, runAction } from "./run";

export async function submitForApproval(_prev: unknown, formData: FormData): Promise<ActionResult<{ state: string }>> {
  return runAction(z.object({ id: z.uuid() }), formToObject(formData), async ({ id }) => {
    const ctx = await authorize("quotations.create");
    const q = await loadEditableQuotation(id, ctx);
    const { data, error } = await createAdminClient().rpc("request_approval", { p_org: ctx.membership.organizationId, p_id: id, p_actor: ctx.user.id });
    if (error) throw fromDbError(error, "We couldn't submit the quotation.");
    const state = data as string;
    if (state === "pending") {
      await logActivity({ organizationId: ctx.membership.organizationId, actorId: ctx.user.id, entityType: "quotation", entityId: id, action: "submitted", metadata: { number: q.number } });
    }
    revalidatePath(`/quotations/${id}`);
    revalidatePath("/approvals");
    return { ok: true, data: { state }, message: state === "pending" ? "Submitted for approval. Approvers have been notified." : "No approval is needed for this quotation. You can send it." };
  });
}

const decideSchema = z.object({
  requestId: z.uuid(),
  decision: z.enum(["approve", "reject"]),
  comment: z.string().trim().max(2000).optional().transform((v) => v || null),
});

export async function decideApproval(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(decideSchema, formToObject(formData), async ({ requestId, decision, comment }) => {
    const ctx = await authorize("quotations.approve");
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("decide_approval", { p_org: ctx.membership.organizationId, p_request_id: requestId, p_actor: ctx.user.id, p_approve: decision === "approve", p_comment: comment });
    if (error) throw fromDbError(error, "We couldn't record the decision.");
    const { data: req } = await admin.from("approval_requests").select("quotation_id").eq("organization_id", ctx.membership.organizationId).eq("id", requestId).single();
    const result = data as { status: string };
    await logActivity({
      organizationId: ctx.membership.organizationId, actorId: ctx.user.id, entityType: "quotation", entityId: req?.quotation_id ?? null,
      action: decision === "approve" ? (result.status === "approved" ? "approved" : "approval_step") : "rejected_internal",
      metadata: comment ? { reason: comment } : {},
    });
    revalidatePath("/approvals");
    if (req) revalidatePath(`/quotations/${req.quotation_id}`);
    return { ok: true, data: undefined };
  });
}
