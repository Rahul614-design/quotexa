"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { formatDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { authorize } from "@/server/auth/session";
import { createAdminClient } from "@/server/db/admin";
import { createClient } from "@/server/db/server";
import { fromDbError, UserFacingError } from "@/server/errors";
import { emailLayout, isEmailConfigured, sendEmail } from "@/server/integrations/email";
import { logActivity } from "@/server/services/activity";
import { createPortalLink, revokePortalLinks } from "@/server/services/portal";
import { loadEditableQuotation } from "@/server/services/quotations";
import { canSendWhatsApp, sendAndRecordWhatsApp } from "@/server/services/whatsapp";
import { portalTokenFromUrl, toWhatsAppNumber } from "@/lib/whatsapp";
import { formToObject, runAction } from "./run";

export type ShareResult = ActionResult<{ url: string; emailed: boolean; emailNote: string | null; whatsappSent: boolean; whatsappNote: string | null; whatsappText: string; phone: string | null }>;

/**
 * Sends a quotation: marks it sent (the database refuses if approval is
 * still needed), creates the customer's link, and emails it when email is
 * set up and the customer has an address. Always returns the link so it can
 * also be shared on WhatsApp or copied.
 */
export async function shareQuotation(_prev: unknown, formData: FormData): Promise<ShareResult> {
  const schema = z.object({ id: z.uuid(), email: z.literal("on").optional(), whatsapp: z.literal("on").optional() });
  return runAction(schema, formToObject(formData), async ({ id, email, whatsapp }) => {
    const ctx = await authorize("quotations.create");
    const org = ctx.membership.organizationId;
    const q0 = await loadEditableQuotation(id, ctx);
    if (!["draft", "approved", "sent", "viewed"].includes(q0.status)) throw new UserFacingError(`A ${q0.status} quotation can't be sent.`);
    const admin = createAdminClient();
    if (q0.status === "draft" || q0.status === "approved") {
      const { error } = await admin.rpc("transition_quotation", { p_org: org, p_id: id, p_actor: ctx.user.id, p_to: "sent", p_reason: null });
      if (error) throw fromDbError(error, "We couldn't send the quotation.");
    }
    const supabase = await createClient();
    const { data: q } = await supabase.from("quotations").select("number, title, valid_until, grand_total, customer:customers(name, email, phone)").eq("organization_id", org).eq("id", id).single();
    if (!q) throw new UserFacingError("Quotation not found.", "not_found");
    const c = q.customer as unknown as { name: string; email: string | null; phone: string | null } | null;
    const url = await createPortalLink(org, id, q.valid_until, ctx.user.id);

    let emailed = false;
    let emailNote: string | null = null;
    if (email) {
      if (!isEmailConfigured()) emailNote = "Email isn't set up yet, so nothing was emailed. Share the link instead.";
      else if (!c?.email) emailNote = "This customer has no email address. Share the link instead.";
      else {
        try {
          const { html, text } = emailLayout({
            heading: `Quotation ${q.number} from ${ctx.membership.organizationName}`,
            paragraphs: [`Dear ${c.name},`, `Please find our quotation "${q.title}" for ${formatINR(q.grand_total)}, valid until ${formatDate(q.valid_until)}.`, "You can view it, download the PDF, ask questions or accept it online."],
            cta: { label: "View quotation", url },
            footer: `Sent by ${ctx.user.fullName} at ${ctx.membership.organizationName} using Quotexa.`,
          });
          await sendEmail({ to: c.email, subject: `Quotation ${q.number} from ${ctx.membership.organizationName}`, html, text, replyTo: ctx.user.email });
          emailed = true;
        } catch (err) {
          console.error("[quotation-email-failed]", err);
          emailNote = "The email could not be sent. Share the link instead.";
        }
      }
    }
    let whatsappSent = false;
    let whatsappNote: string | null = null;
    if (whatsapp) {
      if (!(await canSendWhatsApp(org))) whatsappNote = "WhatsApp sending isn't available yet, so nothing was sent on WhatsApp. Use the Share on WhatsApp button instead.";
      else if (!c?.phone) whatsappNote = "This customer has no phone number, so nothing was sent on WhatsApp.";
      else {
        try {
          await sendAndRecordWhatsApp({
            organizationId: org, actorId: ctx.user.id, quotationId: id, phone: c.phone, template: "quotation",
            bodyParams: [c.name, ctx.membership.organizationName, q.number, formatINR(q.grand_total), formatDate(q.valid_until)],
            buttonUrlSuffix: portalTokenFromUrl(url) ?? undefined,
          });
          whatsappSent = true;
        } catch (err) {
          whatsappNote = err instanceof UserFacingError ? err.message : "WhatsApp couldn't send the message. Share the link yourself for now.";
          if (!(err instanceof UserFacingError)) console.error("[quotation-whatsapp-failed]", err);
        }
      }
    }
    await logActivity({ organizationId: org, actorId: ctx.user.id, entityType: "quotation", entityId: id, action: q0.status === "sent" || q0.status === "viewed" ? "link_created" : "sent", metadata: { number: q.number, emailed, whatsapp: whatsappSent } });
    revalidatePath(`/quotations/${id}`);
    revalidatePath("/quotations");
    const whatsappText = `Dear ${c?.name ?? "Sir/Madam"}, please find our quotation ${q.number} (${formatINR(q.grand_total)}) here: ${url}`;
    return { ok: true, data: { url, emailed, emailNote, whatsappSent, whatsappNote, whatsappText, phone: toWhatsAppNumber(c?.phone) } };
  });
}

/**
 * Reminds the customer on WhatsApp about a sent quotation. Only the newest
 * customer link works and Quotexa keeps only a fingerprint of it, so the
 * reminder carries a fresh link (older links stop working).
 */
export async function remindOnWhatsApp(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.uuid() }), formToObject(formData), async ({ id }) => {
    const ctx = await authorize("quotations.create");
    const org = ctx.membership.organizationId;
    const q0 = await loadEditableQuotation(id, ctx);
    if (!["sent", "viewed"].includes(q0.status)) throw new UserFacingError("Only sent quotations that the customer hasn't answered can be reminded.");
    if (!(await canSendWhatsApp(org))) throw new UserFacingError("WhatsApp sending isn't available yet.");
    const supabase = await createClient();
    const { data: q } = await supabase.from("quotations").select("number, valid_until, grand_total, customer:customers(name, phone)").eq("organization_id", org).eq("id", id).single();
    if (!q) throw new UserFacingError("Quotation not found.", "not_found");
    const c = q.customer as unknown as { name: string; phone: string | null } | null;
    if (!c?.phone) throw new UserFacingError("This customer has no phone number. Add one on the customer page first.");
    const url = await createPortalLink(org, id, q.valid_until, ctx.user.id);
    await sendAndRecordWhatsApp({
      organizationId: org, actorId: ctx.user.id, quotationId: id, phone: c.phone, template: "reminder",
      bodyParams: [c.name, ctx.membership.organizationName, q.number, formatINR(q.grand_total), formatDate(q.valid_until)],
      buttonUrlSuffix: portalTokenFromUrl(url) ?? undefined,
    });
    revalidatePath(`/quotations/${id}`);
    return { ok: true, data: undefined, message: "Reminder sent on WhatsApp." };
  });
}

export async function revokeQuotationLinks(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.uuid() }), formToObject(formData), async ({ id }) => {
    const ctx = await authorize("quotations.create");
    const q = await loadEditableQuotation(id, ctx);
    await revokePortalLinks(ctx.membership.organizationId, id);
    await logActivity({ organizationId: ctx.membership.organizationId, actorId: ctx.user.id, entityType: "quotation", entityId: id, action: "link_revoked", metadata: { number: q.number } });
    revalidatePath(`/quotations/${id}`);
    return { ok: true, data: undefined, message: "The customer link is turned off." };
  });
}
