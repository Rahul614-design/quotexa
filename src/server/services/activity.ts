import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/server/db/admin";

type ActivityInput = {
  organizationId: string | null;
  actorId: string | null;
  actorType?: "user" | "customer" | "system" | "platform_admin";
  entityType: string;
  entityId?: string | null;
  action: string;
  metadata?: Record<string, unknown>;
};

/**
 * Appends to the audit trail. Uses the server role because members cannot
 * write activity_logs directly (so they cannot forge or erase history).
 * Callers must have already authorized the action being logged.
 * A logging failure is reported but never blocks the user's action.
 */
export async function logActivity(input: ActivityInput) {
  try {
    const h = await headers();
    const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    const { error } = await createAdminClient().from("activity_logs").insert({
      organization_id: input.organizationId,
      actor_id: input.actorId,
      actor_type: input.actorType ?? "user",
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      action: input.action,
      metadata: input.metadata ?? {},
      ip: ip && /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null,
    });
    if (error) throw error;
  } catch (err) {
    console.error("[activity] failed to write audit log", { action: input.action, entity: input.entityType, err });
  }
}
