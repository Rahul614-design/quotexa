"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/server/db/server";
import { authorize } from "@/server/auth/session";
import { fromDbError } from "@/server/errors";

export async function markAllNotificationsRead() {
  const { user, membership } = await authorize();
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .eq("organization_id", membership.organizationId)
    .is("read_at", null);
  if (error) throw fromDbError(error);
  revalidatePath("/", "layout");
}
