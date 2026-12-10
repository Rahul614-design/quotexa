import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/server/db/admin";
import { UserFacingError } from "@/server/errors";

/** Best-effort client IP from Vercel's proxy headers. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

/**
 * Fixed-window rate limit backed by Postgres (works across serverless instances).
 * Throws a friendly error when the limit is exceeded. Fails closed in production
 * if the limiter is unavailable, and open in development.
 */
export async function rateLimit(bucket: string, identifier: string, limit: number, windowSeconds: number) {
  const key = `${bucket}:${identifier}`.slice(0, 200);
  try {
    const { data, error } = await createAdminClient().rpc("check_rate_limit", {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) throw error;
    if (data === false) {
      throw new UserFacingError("Too many attempts. Please wait a few minutes and try again.", "rate_limited");
    }
  } catch (err) {
    if (err instanceof UserFacingError) throw err;
    console.error("[rate-limit] limiter unavailable", err);
    if (process.env.NODE_ENV === "production") {
      throw new UserFacingError("Please try again in a moment.", "rate_limited");
    }
  }
}
