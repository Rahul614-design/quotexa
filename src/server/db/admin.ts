import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/server/env";

/**
 * Supabase client with the secret (service-role) key. It BYPASSES Row Level
 * Security, so it is only allowed in a few audited places:
 *   1. Rate limiting (check_rate_limit)
 *   2. Payment and email webhooks
 *   3. Scheduled jobs (cron)
 *   4. Customer portal token lookup
 *   5. Super admin panel (after a platform-admin check)
 * Every caller must scope its queries to an organization it has verified.
 */
export function createAdminClient() {
  return createClient(publicEnv.supabaseUrl, serverEnv.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
