import "server-only";
import { createAdminClient } from "@/server/db/admin";
import { fromDbError, UserFacingError } from "@/server/errors";
import { isWhatsAppConfigured, sendWhatsAppTemplate, type WhatsAppTemplate } from "@/server/integrations/whatsapp";
import { rateLimit } from "@/server/rate-limit";
import { logActivity } from "@/server/services/activity";

type SendRecordInput = {
  organizationId: string;
  actorId: string;
  quotationId: string;
  paymentId?: string | null;
  phone: string | null;
  template: WhatsAppTemplate;
  bodyParams: string[];
  buttonUrlSuffix?: string;
};

/** True when Quotexa can send WhatsApp messages and this business's plan includes it. */
export async function canSendWhatsApp(organizationId: string): Promise<boolean> {
  if (!isWhatsAppConfigured()) return false;
  const { data } = await createAdminClient().rpc("org_has_feature", { p_org: organizationId, p_feature: "whatsapp" });
  return data === true;
}

/**
 * Sends one WhatsApp template and records it. The caller has already checked
 * that the user may act on the quotation. Counts against the plan's monthly
 * allowance first (and gives it back if Meta refuses at once), and limits each
 * person to 60 messages an hour so a mistake can't run up Meta's bill.
 */
export async function sendAndRecordWhatsApp(input: SendRecordInput): Promise<{ messageId: string }> {
  if (!isWhatsAppConfigured()) throw new UserFacingError("WhatsApp sending is not set up yet.");
  if (!input.phone) throw new UserFacingError("This customer has no phone number. Add one on the customer page first.");
  await rateLimit("whatsapp", input.actorId, 60, 3600);
  const admin = createAdminClient();
  const { error: quotaError } = await admin.rpc("use_whatsapp_quota", { p_org: input.organizationId });
  if (quotaError) throw fromDbError(quotaError, "WhatsApp sending isn't available on your plan.");

  let sent: { messageId: string; to: string };
  try {
    sent = await sendWhatsAppTemplate({ to: input.phone, template: input.template, bodyParams: input.bodyParams, buttonUrlSuffix: input.buttonUrlSuffix });
  } catch (err) {
    await admin.rpc("refund_whatsapp_quota", { p_org: input.organizationId });
    throw err;
  }

  const { error } = await admin.from("whatsapp_messages").insert({
    organization_id: input.organizationId,
    quotation_id: input.quotationId,
    payment_id: input.paymentId ?? null,
    sent_by: input.actorId,
    to_phone: sent.to,
    template: input.template,
    wa_message_id: sent.messageId,
  });
  if (error) console.error("[whatsapp] could not record message", sent.messageId, error);
  await logActivity({
    organizationId: input.organizationId,
    actorId: input.actorId,
    entityType: "quotation",
    entityId: input.quotationId,
    action: `whatsapp_${input.template}`,
    metadata: { to: `…${sent.to.slice(-4)}`, message_id: sent.messageId },
  });
  return { messageId: sent.messageId };
}

/** Latest WhatsApp message for a quotation, for the status line on its page. */
export async function latestWhatsAppMessage(organizationId: string, quotationId: string) {
  const { data } = await createAdminClient()
    .from("whatsapp_messages")
    .select("template, status, error, created_at, updated_at")
    .eq("organization_id", organizationId)
    .eq("quotation_id", quotationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data;
}
