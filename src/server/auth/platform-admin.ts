import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { createClient } from "@/server/db/server";
import { UserFacingError } from "@/server/errors";
import { getUser, requireUser, type SessionUser } from "./session";

/** Whether the signed-in user is a Quotexa platform admin (row in platform_admins). */
export const isPlatformAdmin = cache(async (): Promise<boolean> => {
  const user = await getUser();
  if (!user) return false;
  const { data } = await (await createClient()).rpc("is_platform_admin");
  return data === true;
});

/** For /admin pages. Non-admins get a plain 404 so the panel's existence is not revealed. */
export async function requirePlatformAdmin(): Promise<SessionUser> {
  const user = await requireUser("/admin");
  if (!(await isPlatformAdmin())) notFound();
  return user;
}

/** For admin server actions. */
export async function authorizePlatformAdmin(): Promise<SessionUser> {
  const user = await getUser();
  if (!user) throw new UserFacingError("Your session has expired. Please sign in again.", "unauthenticated");
  if (!(await isPlatformAdmin())) throw new UserFacingError("You don't have permission to do that.", "forbidden");
  return user;
}
