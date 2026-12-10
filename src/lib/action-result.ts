/** Shape every Server Action returns, so forms can show errors consistently. */
export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

export type FormState<T = undefined> = ActionResult<T> | null;
