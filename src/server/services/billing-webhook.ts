import "server-only";
import type { createAdminClient } from "@/server/db/admin";
import { logActivity } from "@/server/services/activity";

type Event = { event: string; payload: Record<string, { entity: Record<string, unknown> & { id: string } } | undefined> };

const ts = (v: unknown) => (typeof v === "number" && v > 0 ? new Date(v * 1000).toISOString() : null);

/**
 * Razorpay subscription events, after the webhook route verified the signature.
 * The subscription is matched by its id, saved when the owner started checkout,
 * so notes in the payload are never trusted to pick the organization.
 */
export async function handleSubscriptionEvent(event: Event, admin: ReturnType<typeof createAdminClient>): Promise<void> {
  const sub = event.payload.subscription?.entity;
  if (!sub) return;
  const { data: orgId, error } = await admin.rpc("apply_subscription_event", {
    p_subscription_id: sub.id,
    p_event: event.event,
    p_period_start: ts(sub.current_start),
    p_period_end: ts(sub.current_end),
  });
  if (error) throw new Error(`apply_subscription_event: ${error.message}`);
  if (!orgId) {
    console.warn("[razorpay webhook] subscription not linked to any organization", sub.id, event.event);
    return;
  }
  await logActivity({ organizationId: orgId as string, actorId: null, actorType: "system", entityType: "organization", entityId: orgId as string, action: event.event.replace(".", "_"), metadata: { subscription_id: sub.id, status: sub.status } });
}
