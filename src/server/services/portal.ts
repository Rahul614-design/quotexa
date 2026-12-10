import "server-only";
import { publicEnv } from "@/lib/env";
import { addDays, localDate } from "@/lib/dates";
import { createAdminClient } from "@/server/db/admin";
import { fromDbError } from "@/server/errors";
import { hashToken, newToken } from "@/server/services/invitations";

export const portalUrl = (token: string) => `${publicEnv.siteUrl}/q/${token}`;

/**
 * Creates the customer's link for a quotation and revokes older ones, so only
 * the newest link works. Links stay open 60 days past the validity date so
 * customers can still see what they were sent. Only the hash is stored.
 */
export async function createPortalLink(organizationId: string, quotationId: string, validUntil: string, actorId: string) {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const { error: revokeError } = await admin.from("customer_portal_tokens").update({ revoked_at: now }).eq("organization_id", organizationId).eq("quotation_id", quotationId).is("revoked_at", null);
  if (revokeError) throw fromDbError(revokeError, "We couldn't create the link.");
  const token = newToken();
  const until = addDays(validUntil > localDate(new Date()) ? validUntil : localDate(new Date()), 60);
  const { error } = await admin.from("customer_portal_tokens").insert({
    organization_id: organizationId,
    quotation_id: quotationId,
    token_hash: hashToken(token),
    expires_at: `${until}T23:59:59+05:30`,
    created_by: actorId,
  });
  if (error) throw fromDbError(error, "We couldn't create the link.");
  return portalUrl(token);
}

export async function revokePortalLinks(organizationId: string, quotationId: string) {
  const { error } = await createAdminClient().from("customer_portal_tokens").update({ revoked_at: new Date().toISOString() }).eq("organization_id", organizationId).eq("quotation_id", quotationId).is("revoked_at", null);
  if (error) throw fromDbError(error, "We couldn't turn off the link.");
}

/** Finds the quotation behind a portal token, or null if the link is not valid. */
export async function lookupPortalToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const { data, error } = await createAdminClient().rpc("portal_lookup", { p_token_hash: hashToken(token) });
  if (error) throw new Error(`Portal lookup failed: ${error.message}`);
  const row = (Array.isArray(data) ? data[0] : data) as { token_id: string; organization_id: string; quotation_id: string } | undefined;
  return row ?? null;
}
