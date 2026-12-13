"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { formatINR } from "@/lib/money";
import { paymentLinkSchema, paymentSchema, voidPaymentSchema } from "@/lib/validation/payment";
import { publicEnv } from "@/lib/env";
import { toWhatsAppNumber } from "@/lib/whatsapp";
import { canSendWhatsApp, sendAndRecordWhatsApp } from "@/server/services/whatsapp";
import { authorize } from "@/server/auth/session";
import { createAdminClient } from "@/server/db/admin";
import { createClient } from "@/server/db/server";
import { fromDbError, UserFacingError } from "@/server/errors";
import { cancelPaymentLink, createPaymentLink, isRazorpayConfigured, toPaise } from "@/server/integrations/razorpay";
import { logActivity } from "@/server/services/activity";
import { formToObject, runAction } from "./run";

function refresh(quotationId: string | null, customerId?: string | null) {
  if (quotationId) revalidatePath(`/quotations/${quotationId}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
  revalidatePath("/payments");
  revalidatePath("/reports");
  revalidatePath("/dashboard");
}

export async function recordPayment(_prev: unknown, formData: FormData): Promise<ActionResult<{ id: string; receipt: string }>> {
  return runAction(paymentSchema, formToObject(formData), async (input) => {
    const ctx = await authorize("payments.manage");
    const org = ctx.membership.organizationId;
    const { data, error } = await createAdminClient().rpc("record_payment", {
      p_org: org,
      p_actor: ctx.user.id,
      p: { quotation_id: input.quotationId, amount: input.amount, mode: input.mode, paid_at: input.paidAt, reference: input.reference, notes: input.notes },
    });
    if (error) throw fromDbError(error, "We couldn't record the payment.");
    const row = data as { id: string; receipt_number: string; amount: string; customer_id: string; is_advance: boolean };
    await logActivity({ organizationId: org, actorId: ctx.user.id, entityType: "quotation", entityId: input.quotationId, action: "payment_recorded", metadata: { payment_id: row.id, amount: row.amount, mode: input.mode, receipt: row.receipt_number, advance: row.is_advance } });
    refresh(input.quotationId, row.customer_id);
    return { ok: true, data: { id: row.id, receipt: row.receipt_number }, message: `Payment of ${formatINR(row.amount)} recorded. Receipt ${row.receipt_number}.` };
  });
}

export async function voidPayment(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(voidPaymentSchema, formToObject(formData), async ({ id, reason }) => {
    const ctx = await authorize("payments.manage");
    const org = ctx.membership.organizationId;
    const admin = createAdminClient();
    const { data: before } = await admin.from("payments").select("status, mode, razorpay_payment_link_id").eq("organization_id", org).eq("id", id).maybeSingle();
    if (!before) throw new UserFacingError("Payment not found.", "not_found");
    // An open online link is cancelled at Razorpay first, so the customer can no longer pay it.
    if (before.status === "pending" && before.mode === "razorpay" && before.razorpay_payment_link_id) {
      await cancelPaymentLink(before.razorpay_payment_link_id);
    }
    const { data, error } = await admin.rpc("void_payment", { p_org: org, p_actor: ctx.user.id, p_id: id, p_reason: reason });
    if (error) throw fromDbError(error, "We couldn't void the payment.");
    const row = data as { quotation_id: string | null; customer_id: string; amount: string; receipt_number: string | null };
    await logActivity({ organizationId: org, actorId: ctx.user.id, entityType: "quotation", entityId: row.quotation_id, action: before.status === "pending" ? "payment_link_cancelled" : "payment_voided", metadata: { payment_id: id, amount: row.amount, receipt: row.receipt_number, reason } });
    refresh(row.quotation_id, row.customer_id);
    return { ok: true, data: undefined, message: before.status === "pending" ? "Payment link cancelled." : "Payment voided." };
  });
}

export async function createQuotationPaymentLink(_prev: unknown, formData: FormData): Promise<ActionResult<{ url: string; whatsappText: string; phone: string | null; whatsappSent: boolean; whatsappNote: string | null }>> {
  return runAction(paymentLinkSchema.extend({ whatsapp: z.literal("on").optional() }), formToObject(formData), async ({ quotationId, amount, whatsapp }) => {
    const ctx = await authorize("payments.manage");
    if (!isRazorpayConfigured()) throw new UserFacingError("Online payments are not set up yet. Add the Razorpay keys first.");
    const org = ctx.membership.organizationId;
    const admin = createAdminClient();
    // Check the amount before asking Razorpay, then again when saving (another link may have been made meanwhile).
    const { error: checkError } = await admin.rpc("check_link_amount", { p_org: org, p_quotation: quotationId, p_amount: amount });
    if (checkError) throw fromDbError(checkError, "We couldn't create the payment link.");
    const supabase = await createClient();
    const { data: q } = await supabase.from("quotations").select("number, title, customer:customers(name, company_name, email, phone), organization:organizations(name)").eq("organization_id", org).eq("id", quotationId).maybeSingle();
    if (!q) throw new UserFacingError("Quotation not found.", "not_found");
    const c = q.customer as unknown as { name: string; company_name: string | null; email: string | null; phone: string | null };
    const orgName = (q.organization as unknown as { name: string } | null)?.name ?? "";
    const phone = c.phone?.replace(/\D/g, "") || null;
    const link = await createPaymentLink({
      amountPaise: toPaise(amount),
      description: `${orgName}: payment for quotation ${q.number}`,
      referenceId: `${q.number}-${Date.now().toString(36)}`,
      customer: { name: c.company_name || c.name, email: c.email, contact: phone ? `+${phone.length === 10 ? `91${phone}` : phone}` : null },
      callbackUrl: `${publicEnv.siteUrl}/payment-complete`,
    });
    const { data, error } = await admin.rpc("add_payment_link", { p_org: org, p_actor: ctx.user.id, p_quotation: quotationId, p_amount: amount, p_link_id: link.id, p_url: link.short_url });
    if (error) {
      await cancelPaymentLink(link.id).catch((e) => console.error("[razorpay] could not cancel orphan link", link.id, e));
      throw fromDbError(error, "We couldn't save the payment link.");
    }
    const row = data as { id: string; customer_id: string };
    await logActivity({ organizationId: org, actorId: ctx.user.id, entityType: "quotation", entityId: quotationId, action: "payment_link_created", metadata: { payment_id: row.id, amount } });
    refresh(quotationId, row.customer_id);
    let whatsappSent = false;
    let whatsappNote: string | null = null;
    if (whatsapp) {
      if (!(await canSendWhatsApp(org))) whatsappNote = "WhatsApp sending isn't available yet. Use the Share on WhatsApp button instead.";
      else if (!c.phone) whatsappNote = "This customer has no phone number, so nothing was sent on WhatsApp.";
      else {
        try {
          await sendAndRecordWhatsApp({ organizationId: org, actorId: ctx.user.id, quotationId, paymentId: row.id, phone: c.phone, template: "payment", bodyParams: [c.name, orgName, formatINR(amount), q.number, link.short_url] });
          whatsappSent = true;
        } catch (err) {
          whatsappNote = err instanceof UserFacingError ? err.message : "WhatsApp couldn't send the message. Share the link yourself for now.";
          if (!(err instanceof UserFacingError)) console.error("[payment-whatsapp-failed]", err);
        }
      }
    }
    const whatsappText = `Hello ${c.name}, please use this secure link to pay ${formatINR(amount)} for quotation ${q.number}: ${link.short_url}\n\n${orgName}`;
    return { ok: true, data: { url: link.short_url, whatsappText, phone: toWhatsAppNumber(c.phone), whatsappSent, whatsappNote } };
  });
}
