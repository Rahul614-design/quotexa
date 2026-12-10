import "server-only";
import { createClient } from "@/server/db/server";

export type CategoryRow = { id: string; name: string; parent_id: string | null; deleted_at: string | null };

/** Categories as "Parent › Child" options, parents first. */
export async function categoryOptions(organizationId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("product_categories").select("id, name, parent_id, deleted_at").eq("organization_id", organizationId).is("deleted_at", null).order("name");
  if (error) throw new Error(`Could not load categories: ${error.message}`);
  const rows = (data ?? []) as CategoryRow[];
  const parents = rows.filter((r) => !r.parent_id);
  const out: { id: string; label: string }[] = [];
  for (const p of parents) {
    out.push({ id: p.id, label: p.name });
    for (const c of rows.filter((r) => r.parent_id === p.id)) out.push({ id: c.id, label: `${p.name} › ${c.name}` });
  }
  return { options: out, rows };
}
