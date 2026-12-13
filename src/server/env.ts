import "server-only";

/**
 * Server-only secrets. Importing this file from a Client Component fails the
 * build (the "server-only" import), so secrets can never reach the browser.
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing server environment variable ${name}. See .env.example.`);
  }
  return value;
}

export const serverEnv = {
  get supabaseSecretKey() {
    return process.env.SUPABASE_SECRET_KEY ?? required("SUPABASE_SERVICE_ROLE_KEY");
  },
  get resendApiKey() {
    return process.env.RESEND_API_KEY;
  },
  get emailFrom() {
    return process.env.EMAIL_FROM ?? "Quotexa <no-reply@mail.quotexa.in>";
  },
  get whatsappAccessToken() {
    return process.env.WHATSAPP_ACCESS_TOKEN;
  },
  get whatsappPhoneNumberId() {
    return process.env.WHATSAPP_PHONE_NUMBER_ID;
  },
  get whatsappAppSecret() {
    return process.env.WHATSAPP_APP_SECRET;
  },
  get whatsappVerifyToken() {
    return process.env.WHATSAPP_VERIFY_TOKEN;
  },
  get whatsappApiVersion() {
    const v = process.env.WHATSAPP_API_VERSION;
    return v && /^v\d+\.\d+$/.test(v) ? v : "v24.0";
  },
  get whatsappTemplateLang() {
    return process.env.WHATSAPP_TEMPLATE_LANG || "en";
  },
  get razorpayKeyId() {
    return process.env.RAZORPAY_KEY_ID;
  },
  get razorpayKeySecret() {
    return process.env.RAZORPAY_KEY_SECRET;
  },
  get razorpayWebhookSecret() {
    return process.env.RAZORPAY_WEBHOOK_SECRET;
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
};
