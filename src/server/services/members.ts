import "server-only";
import { createClient } from "@/server/db/server";

/** Active members of an organization, for assignment dropdowns. */
export async function listActiveMembers(organizationId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organization_members")
    .select("user_id, role, profile:profiles!organization_members_user_id_profiles_fkey(full_name, email)")
    .eq("organization_id", organizationId)
    .eq("status", "active");
  if (error) throw new Error(`Could not load members: ${error.message}`);
  return (data ?? []).map((m) => {
    const p = m.profile as unknown as { full_name: string; email: string | null } | null;
    return { id: m.user_id as string, role: m.role as string, name: p?.full_name || p?.email || "Member" };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
