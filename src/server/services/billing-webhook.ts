import "server-only";
import type { createAdminClient } from "@/server/db/admin";

type Event = { event: string; payload: Record<string, { entity: Record<string, unknown> & { id: string } } | undefined> };

/** Subscription billing events (Phase 7). Events are already stored by the webhook route. */
export async function handleSubscriptionEvent(_event: Event, _admin: ReturnType<typeof createAdminClient>): Promise<void> {
  return;
}
