import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { UserFacingError } from "@/server/errors";

/** Converts FormData to a plain object (repeated keys become arrays). */
export function formToObject(formData: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION")) continue;
    if (key in out) {
      const prev = out[key];
      out[key] = Array.isArray(prev) ? [...prev, value] : [prev, value];
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Validates input, runs the action, and converts failures into a result the
 * form can display. Unexpected errors are logged with a reference id and never
 * leak internals to the browser.
 *
 * Note: Next.js redirect() works by throwing; such errors are re-thrown.
 */
export async function runAction<S extends z.ZodType, T = undefined>(
  schema: S,
  input: unknown,
  fn: (data: z.infer<S>) => Promise<ActionResult<T> | void>,
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "_form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { ok: false, error: "Please correct the highlighted fields.", fieldErrors };
  }
  try {
    const result = await fn(parsed.data);
    return result ?? ({ ok: true, data: undefined } as ActionResult<T>);
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof UserFacingError) return { ok: false, error: err.message };
    const ref = crypto.randomUUID().slice(0, 8);
    console.error(`[action-error ${ref}]`, err);
    return { ok: false, error: `Something went wrong. Please try again. (ref ${ref})` };
  }
}

