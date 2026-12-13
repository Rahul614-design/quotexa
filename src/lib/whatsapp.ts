/**
 * WhatsApp helpers shared by the server and tests (no secrets here).
 */

/**
 * Turns a phone number typed in India into WhatsApp's format: digits only,
 * with the country code. 10-digit numbers starting 6-9 get 91; numbers typed
 * with +, 00 or a leading 0 are cleaned. Returns null when it can't be a mobile number.
 */
export function toWhatsAppNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  let digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) {
    // Already international.
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = `91${digits.slice(1)}`;
  } else if (digits.length === 10) {
    if (!/^[6-9]/.test(digits)) return null;
    digits = `91${digits}`;
  }
  if (digits.startsWith("91") && digits.length !== 12) return null;
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

/**
 * Template variables can't contain new lines, tabs or more than four spaces
 * in a row, and Meta caps their length; keep them short and on one line.
 */
export function cleanTemplateParam(text: string, max = 200): string {
  const one = text.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  const cut = one.length > max ? `${one.slice(0, max - 1)}…` : one;
  return cut || "-";
}

/** The part of a customer link after /q/, used as the template's URL button suffix. */
export function portalTokenFromUrl(url: string): string | null {
  const m = /\/q\/([A-Za-z0-9_-]+)\/?$/.exec(url);
  return m ? m[1] : null;
}

/** Delivery statuses only move forward (a late "sent" must not undo "read"). */
const RANK: Record<string, number> = { accepted: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
export function isNewerStatus(current: string, next: string): boolean {
  return (RANK[next] ?? -1) > (RANK[current] ?? -1);
}
