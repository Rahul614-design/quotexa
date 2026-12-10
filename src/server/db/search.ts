import "server-only";

/**
 * Makes user text safe for a PostgREST `or=(col.ilike.*x*)` filter: removes
 * characters that have meaning in the filter syntax (commas, parentheses,
 * wildcards, quotes, backslashes) and limits length.
 */
export function ilikeTerm(raw: string | undefined | null): string | null {
  const cleaned = (raw ?? "").replace(/[,()*%\\"'.:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return cleaned.length > 0 ? cleaned : null;
}

/** `col1.ilike.*term*,col2.ilike.*term*` for supabase `.or()`. */
export function orIlike(columns: string[], term: string) {
  return columns.map((c) => `${c}.ilike.*${term}*`).join(",");
}
