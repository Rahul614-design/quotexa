import "server-only";

/** An error whose message is safe and useful to show to the user. */
export class UserFacingError extends Error {
  constructor(
    message: string,
    public readonly code: "unauthenticated" | "forbidden" | "not_found" | "invalid" | "rate_limited" | "plan_limit" | "conflict" = "invalid",
  ) {
    super(message);
    this.name = "UserFacingError";
  }
}

type PgLikeError = { code?: string; message?: string; hint?: string | null; details?: string | null };

/**
 * Turns a Supabase/Postgres error into a UserFacingError. Messages raised
 * deliberately by our database functions are passed through; anything else is
 * logged with a reference and replaced by a generic message.
 */
export function fromDbError(error: PgLikeError, fallback = "Something went wrong. Please try again."): UserFacingError {
  const code = error.code ?? "";
  if (error.hint?.startsWith("plan_limit:")) return new UserFacingError(error.message ?? fallback, "plan_limit");
  // Raised by our own functions with a clear message.
  if (["42501", "P0001", "P0002", "22023"].includes(code) && error.message && !/row-level security|permission denied/i.test(error.message)) {
    return new UserFacingError(error.message, code === "42501" ? "forbidden" : "invalid");
  }
  if (code === "42501" || /row-level security|permission denied/i.test(error.message ?? "")) {
    return new UserFacingError("You don't have permission to do that.", "forbidden");
  }
  if (code === "23505") return new UserFacingError("That already exists.", "conflict");
  if (code === "23514") return new UserFacingError("Some of the values are not valid. Please check and try again.", "invalid");
  const ref = crypto.randomUUID().slice(0, 8);
  console.error(`[db-error ${ref}]`, { code, message: error.message, details: error.details });
  return new UserFacingError(`${fallback} (ref ${ref})`);
}
