import "server-only";
import { Resend } from "resend";
import { serverEnv } from "@/server/env";

/**
 * Transactional email through Resend.
 *
 * Configuration: RESEND_API_KEY and EMAIL_FROM (a verified sender domain).
 * Without an API key, emails are printed to the server log in development
 * and the send fails loudly in production, so nothing is silently dropped.
 */
export type EmailMessage = { to: string; subject: string; html: string; text: string; replyTo?: string };

export async function sendEmail(message: EmailMessage): Promise<{ id: string | null }> {
  const apiKey = serverEnv.resendApiKey;
  if (!apiKey) {
    if (serverEnv.isProduction) throw new Error("Email is not configured (RESEND_API_KEY missing).");
    console.info(`[email:dev] To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}`);
    return { id: null };
  }
  const resend = new Resend(apiKey);
  const { data, error } = await resend.emails.send({
    from: serverEnv.emailFrom,
    to: message.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
    replyTo: message.replyTo,
  });
  if (error) throw new Error(`Email send failed: ${error.message}`);
  return { id: data?.id ?? null };
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Minimal branded layout shared by all Quotexa emails. */
export function emailLayout(opts: { heading: string; paragraphs: string[]; cta?: { label: string; url: string }; footer?: string }) {
  const paras = opts.paragraphs.map((p) => `<p style="margin:0 0 16px;color:#334155;font-size:15px;line-height:22px">${escape(p)}</p>`).join("");
  const cta = opts.cta
    ? `<p style="margin:24px 0"><a href="${escape(opts.cta.url)}" style="background:#2563EB;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;font-size:15px;display:inline-block">${escape(opts.cta.label)}</a></p>
       <p style="margin:0 0 16px;color:#64748B;font-size:13px">Or paste this link into your browser:<br><span style="word-break:break-all">${escape(opts.cta.url)}</span></p>`
    : "";
  const html = `<!doctype html><html><body style="margin:0;background:#F4F6FA;font-family:Inter,Segoe UI,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px"><tr><td align="center">
  <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #E4E8F0;border-radius:12px;padding:32px">
  <tr><td><div style="font-weight:700;font-size:18px;color:#0B1B3F;margin-bottom:24px">Quotexa</div>
  <h1 style="margin:0 0 16px;font-size:20px;color:#0B1B3F">${escape(opts.heading)}</h1>${paras}${cta}
  <p style="margin:24px 0 0;color:#94A3B8;font-size:12px">${escape(opts.footer ?? "Quotexa · Quotations to conversions. All in one place.")}</p>
  </td></tr></table></td></tr></table></body></html>`;
  const text = [opts.heading, "", ...opts.paragraphs, ...(opts.cta ? ["", `${opts.cta.label}: ${opts.cta.url}`] : [])].join("\n");
  return { html, text };
}

/** Optional emails (notifications, reminders) are skipped when email isn't set up. */
export const isEmailConfigured = () => Boolean(serverEnv.resendApiKey);
