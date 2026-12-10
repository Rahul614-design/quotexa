import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/server/db/server";
import { can, type OrgRole, type Permission } from "@/lib/permissions";
import { UserFacingError } from "@/server/errors";

export const ACTIVE_ORG_COOKIE = "qx_org";

export type SessionUser = { id: string; email: string; emailVerified: boolean; fullName: string };

export type Membership = {
  organizationId: string;
  organizationName: string;
  logoPath: string | null;
  role: OrgRole;
  onboardingStep: number;
  onboardingCompleted: boolean;
};

/**
 * The signed-in user, verified with Supabase Auth on the server
 * (getUser() calls the Auth server, so a forged cookie is rejected).
 * Cached per request.
 */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const u = data.user;
  return {
    id: u.id,
    email: (u.email ?? "").toLowerCase(),
    emailVerified: Boolean(u.email_confirmed_at),
    fullName: (u.user_metadata?.full_name as string | undefined) ?? "",
  };
});

/** For pages: redirects to login (or email verification) when needed. */
export async function requireUser(nextPath?: string): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect(nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : "/login");
  if (!user.emailVerified) redirect("/verify-email");
  return user;
}

/** Every active membership of the current user, newest organization last. */
export const getMemberships = cache(async (): Promise<Membership[]> => {
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organization_members")
    .select("role, status, organization:organizations!inner(id, name, logo_path, status, onboarding_step, onboarding_completed_at, deleted_at)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true });
  if (error) throw new Error(`Could not load memberships: ${error.message}`);
  return (data ?? [])
    .map((row) => {
      const org = row.organization as unknown as {
        id: string; name: string; logo_path: string | null; status: string;
        onboarding_step: number; onboarding_completed_at: string | null; deleted_at: string | null;
      };
      if (!org || org.status !== "active" || org.deleted_at) return null;
      return {
        organizationId: org.id,
        organizationName: org.name,
        logoPath: org.logo_path,
        role: row.role as OrgRole,
        onboardingStep: org.onboarding_step,
        onboardingCompleted: Boolean(org.onboarding_completed_at),
      } satisfies Membership;
    })
    .filter((m): m is Membership => m !== null);
});

/**
 * The organization the user is working in. The cookie only expresses a
 * preference; membership is always re-checked against the database.
 */
export const getActiveMembership = cache(async (): Promise<Membership | null> => {
  const memberships = await getMemberships();
  if (memberships.length === 0) return null;
  const preferred = (await cookies()).get(ACTIVE_ORG_COOKIE)?.value;
  if (preferred) {
    const match = memberships.find((m) => m.organizationId === preferred);
    if (match) return match;
  }
  const supabase = await createClient();
  const user = await getUser();
  const { data } = await supabase.from("profiles").select("default_organization_id").eq("id", user!.id).maybeSingle();
  return memberships.find((m) => m.organizationId === data?.default_organization_id) ?? memberships[0];
});

/** For pages inside the app: requires a fully onboarded organization. */
export async function requireOrg(): Promise<{ user: SessionUser; membership: Membership }> {
  const user = await requireUser();
  const membership = await getActiveMembership();
  if (!membership || !membership.onboardingCompleted) redirect("/onboarding");
  return { user, membership };
}

/** For pages: requires a permission, or shows the 403 message. */
export async function requirePagePermission(permission: Permission) {
  const ctx = await requireOrg();
  if (!can(ctx.membership.role, permission)) redirect("/dashboard?denied=1");
  return ctx;
}

/**
 * For server actions: throws a UserFacingError instead of redirecting.
 * When organizationId is given it must be the caller's active membership.
 */
export async function authorize(permission?: Permission, organizationId?: string) {
  const user = await getUser();
  if (!user) throw new UserFacingError("Your session has expired. Please sign in again.", "unauthenticated");
  if (!user.emailVerified) throw new UserFacingError("Please verify your email address first.", "forbidden");
  const membership = await getActiveMembership();
  if (!membership) throw new UserFacingError("You are not a member of any organization.", "forbidden");
  if (organizationId && organizationId !== membership.organizationId) {
    throw new UserFacingError("You don't have access to that organization.", "forbidden");
  }
  if (permission && !can(membership.role, permission)) {
    throw new UserFacingError("You don't have permission to do that.", "forbidden");
  }
  return { user, membership };
}
