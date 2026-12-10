/**
 * Test helpers for running SQL as a specific Supabase user.
 *
 * TEST_DATABASE_URL must point at a disposable database with all migrations
 * applied (see scripts/test-db.sh, or `supabase start` and its local DB URL).
 * Each helper runs inside a transaction that is rolled back, except `admin`
 * setup calls, so tests do not leak state into each other.
 */
import { Pool, type PoolClient } from "pg";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;

export const hasTestDb = Boolean(url);

let pool: Pool | null = null;
function getPool(): Pool {
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  pool ??= new Pool({ connectionString: url, max: 4 });
  return pool;
}

export async function closePool() {
  await pool?.end();
  pool = null;
}

/** Runs SQL as the database owner (bypasses RLS). For test setup only. */
export async function admin<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const res = await getPool().query(sql, params);
  return res.rows as T[];
}

type Role = "anon" | "authenticated" | "service_role";

/**
 * Runs `fn` as the given user through the same role switch PostgREST uses.
 * The transaction is always rolled back unless `commit` is true.
 */
export async function asUser<T>(
  userId: string | null,
  fn: (q: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>) => Promise<T>,
  opts: { role?: Role; commit?: boolean; email?: string } = {},
): Promise<T> {
  const client: PoolClient = await getPool().connect();
  const role: Role = opts.role ?? (userId ? "authenticated" : "anon");
  try {
    await client.query("begin");
    const claims = JSON.stringify(userId ? { sub: userId, role, email: opts.email } : { role });
    await client.query("select set_config('request.jwt.claims', $1, true)", [claims]);
    await client.query(`set local role ${role}`);
    const q = async <R,>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as R[];
    const out = await fn(q);
    await client.query(opts.commit ? "commit" : "rollback");
    return out;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Creates an auth user (and, through the trigger, a profile). */
export async function createUser(opts: { email?: string; verified?: boolean; name?: string } = {}) {
  const id = randomUUID();
  const email = (opts.email ?? `user-${id.slice(0, 8)}@example.test`).toLowerCase();
  await admin(
    `insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, $3, $4)`,
    [id, email, opts.verified === false ? null : new Date(), { full_name: opts.name ?? "Test User" }],
  );
  return { id, email };
}

/** Creates an organization owned by `ownerId` through the real create_organization() function. */
export async function createOrg(ownerId: string, name = "Test Co") {
  return asUser(
    ownerId,
    async (q) => {
      const [row] = await q<{ id: string }>("select public.create_organization($1, $2) as id", [name, "interior_design"]);
      return row.id;
    },
    { commit: true },
  );
}

/** Adds a member directly (test setup shortcut for invitation acceptance). */
export async function addMember(orgId: string, userId: string, role: string) {
  await admin(
    `insert into public.organization_members (organization_id, user_id, role) values ($1, $2, $3::public.org_role)`,
    [orgId, userId, role],
  );
}

/** Runs fn and returns the Postgres error it raised, or null when it succeeded. */
export async function pgError(fn: () => Promise<unknown>): Promise<{ code?: string; message: string } | null> {
  try {
    await fn();
    return null;
  } catch (e) {
    const err = e as { code?: string; message: string };
    return { code: err.code, message: err.message };
  }
}
