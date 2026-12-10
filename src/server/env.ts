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
    return process.env.EMAIL_FROM ?? "Quotexa <no-reply@quotexa.app>";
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
