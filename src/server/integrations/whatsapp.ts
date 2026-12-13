import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/server/env";
import { UserFacingError } from "@/server/errors";
import { cleanTemplateParam, toWhatsAppNumber } from "@/lib/whatsapp";

/**
 * WhatsApp Business Cloud API (Meta), sending from one Quotexa number.
 *
 * Configuration (server only, never NEXT_PUBLIC_):
 *   WHATSAPP_ACCESS_TOKEN     permanent System User token with whatsapp_business_messaging
 *   WHATSAPP_PHONE_NUMBER_ID  the sending number's id from WhatsApp Manager > API setup
 *   WHATSAPP_APP_SECRET       Meta app secret, used to check webhook signatures
 *   WHATSAPP_VERIFY_TOKEN     any text you choose, typed again when adding the webhook
 *   WHATSAPP_API_VERSION      optional, defaults to v24.0
 *   WHATSAPP_TEMPLATE_LANG    optional, defaults to en
 *
 * Businesses message customers first, so Meta only allows pre-approved
 * templates. The template names and their variables are listed in
 * docs/WHATSAPP.md and must be created in WhatsApp Manager exactly as written.
 * Without the token and number id, WhatsApp sending stays hidden and users
 * share links with the ordinary "Share on WhatsApp" button instead.
 */
export const isWhatsAppConfigured = () => Boolean(serverEnv.whatsappAccessToken && serverEnv.whatsappPhoneNumberId);

export const WHATSAPP_TEMPLATES = {
  /** Body: Hello {{1}}, {{2}} has sent you quotation {{3}} for {{4}}, valid until {{5}}. Button (URL): https://quotexa.in/q/{{1}} */
  quotation: "quotexa_quotation",
  /** Body: Hello {{1}}, a reminder from {{2}}: quotation {{3}} for {{4}} is valid until {{5}}. Button (URL): https://quotexa.in/q/{{1}} */
  reminder: "quotexa_quotation_reminder",
  /** Body: Hello {{1}}, {{2}} has requested a payment of {{3}} for quotation {{4}}. Pay securely using this link: {{5}} Thank you for your business. */
  payment: "quotexa_payment_request",
} as const;
export type WhatsAppTemplate = keyof typeof WHATSAPP_TEMPLATES;

type SendInput = {
  to: string;
  template: WhatsAppTemplate;
  bodyParams: string[];
  /** Dynamic part of a URL button (the template holds the fixed start of the URL). */
  buttonUrlSuffix?: string;
};

export async function sendWhatsAppTemplate(input: SendInput): Promise<{ messageId: string; to: string }> {
  const token = serverEnv.whatsappAccessToken;
  const phoneId = serverEnv.whatsappPhoneNumberId;
  if (!token || !phoneId) throw new UserFacingError("WhatsApp sending is not set up yet.");
  const to = toWhatsAppNumber(input.to);
  if (!to) throw new UserFacingError("This customer's phone number doesn't look right. Add a 10-digit mobile number first.");

  const components: unknown[] = [
    { type: "body", parameters: input.bodyParams.map((text) => ({ type: "text", text: cleanTemplateParam(text) })) },
  ];
  if (input.buttonUrlSuffix) {
    components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: input.buttonUrlSuffix }] });
  }

  const res = await fetch(`https://graph.facebook.com/${serverEnv.whatsappApiVersion}/${encodeURIComponent(phoneId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "template",
      template: { name: WHATSAPP_TEMPLATES[input.template], language: { code: serverEnv.whatsappTemplateLang }, components },
    }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number; error_data?: { details?: string } } };
  if (!res.ok || !json.messages?.[0]?.id) {
    console.error("[whatsapp] send failed", res.status, json.error?.code, json.error?.message, json.error?.error_data?.details);
    throw new UserFacingError(whatsAppErrorMessage(json.error?.code));
  }
  return { messageId: json.messages[0].id, to };
}

/** Plain-language reasons for the errors people actually hit. */
export function whatsAppErrorMessage(code: number | undefined): string {
  switch (code) {
    case 131026:
      return "This number can't receive WhatsApp messages. Check the number or share the link another way.";
    case 132001:
    case 132000:
      return "The WhatsApp message template isn't approved yet. Share the link yourself for now.";
    case 131047:
      return "WhatsApp only allows approved templates here. Share the link yourself for now.";
    case 130429:
    case 131056:
      return "WhatsApp is busy for this number. Please try again in a minute.";
    case 190:
      return "Quotexa's WhatsApp connection needs to be renewed. Share the link yourself for now.";
    default:
      return "WhatsApp couldn't send the message. Share the link yourself for now.";
  }
}

/** Meta signs webhook bodies with the app secret (X-Hub-Signature-256: sha256=<hex>). */
export function verifyWhatsAppSignature(raw: string, header: string | null, secret = serverEnv.whatsappAppSecret): boolean {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(raw, "utf8").digest("hex"));
  const given = Buffer.from(header.slice(7));
  return given.length === expected.length && timingSafeEqual(given, expected);
}
