import { type EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/server/db/server";

/**
 * Handles links in Supabase Auth emails (sign-up confirmation, password reset,
 * email change). The email templates must link here with token_hash and type:
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}
 * See docs/SETUP.md for the exact templates.
 */
const ALLOWED_TYPES: EmailOtpType[] = ["signup", "email", "recovery", "invite", "email_change", "magiclink"];

function safeNext(raw: string | null, origin: string): string {
  if (!raw) return "/dashboard";
  try {
    // RedirectTo may be an absolute URL on our own site.
    const url = new URL(raw, origin);
    if (url.origin !== origin) return "/dashboard";
    // A nested next= (from emailRedirectTo) wins.
    const inner = url.searchParams.get("next");
    if (url.pathname === "/auth/confirm" && inner) return safeNext(inner, origin);
    return url.pathname + url.search;
  } catch {
    return "/dashboard";
  }
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"), origin);

  const supabase = await createClient();

  if (tokenHash && type && ALLOWED_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL(type === "recovery" ? "/reset-password" : next, origin));
  } else if (code) {
    // PKCE flow (default links when templates are not customised).
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, origin));
  }

  return NextResponse.redirect(new URL("/login?error=link_expired", origin));
}
