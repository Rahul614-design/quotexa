import { type NextRequest } from "next/server";
import { GET as confirm } from "../confirm/route";

/** Alias kept for Supabase's default redirect URL. */
export function GET(request: NextRequest) {
  return confirm(request);
}
