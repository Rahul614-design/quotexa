import "server-only";
import { createClient } from "@/server/db/server";

/** Short-lived signed URL for a private file the current user may read (RLS on storage applies). */
export async function signedUrl(bucket: "org-assets" | "documents", path: string | null, expiresInSeconds = 600) {
  if (!path) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresInSeconds);
  if (error) {
    console.error("[storage] signed url failed", { bucket, error: error.message });
    return null;
  }
  return data.signedUrl;
}
