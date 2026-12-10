"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import type { FormState } from "@/lib/action-result";
import { publicEnv } from "@/lib/env";
import {
  forgotPasswordSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/validation/auth";
import { createClient } from "@/server/db/server";
import { ACTIVE_ORG_COOKIE, getUser } from "@/server/auth/session";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { UserFacingError } from "@/server/errors";
import { formToObject, runAction } from "./run";

export async function signUp(_prev: FormState, formData: FormData) {
  return runAction(signUpSchema, formToObject(formData), async (input) => {
    await rateLimit("signup:ip", await clientIp(), 10, 3600);
    const supabase = await createClient();
    const next = input.invite ? `/invite/${encodeURIComponent(input.invite)}` : "/onboarding";
    const { data, error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: { full_name: input.fullName },
        emailRedirectTo: `${publicEnv.siteUrl}/auth/confirm?next=${encodeURIComponent(next)}`,
      },
    });
    if (error) {
      if (/password/i.test(error.message)) throw new UserFacingError(error.message);
      if (error.status === 429) throw new UserFacingError("Too many attempts. Please wait a few minutes and try again.");
      console.error("[signUp]", error.message);
      throw new UserFacingError("We couldn't create your account. Please try again.");
    }
    // Supabase returns a user with no identities when the email is already registered.
    // We show the same message either way so the form can't be used to discover accounts.
    void data;
    redirect(`/verify-email?email=${encodeURIComponent(input.email)}`);
  });
}

export async function signIn(_prev: FormState, formData: FormData) {
  return runAction(signInSchema, formToObject(formData), async (input) => {
    const ip = await clientIp();
    await rateLimit("login:ip", ip, 30, 900);
    await rateLimit("login:email", input.email, 10, 900);
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword({ email: input.email, password: input.password });
    if (error) {
      if (error.code === "email_not_confirmed") {
        redirect(`/verify-email?email=${encodeURIComponent(input.email)}`);
      }
      throw new UserFacingError("Incorrect email or password.");
    }
    redirect(input.next ?? "/dashboard");
  });
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  (await cookies()).delete(ACTIVE_ORG_COOKIE);
  redirect("/login");
}

export async function requestPasswordReset(_prev: FormState, formData: FormData) {
  return runAction(forgotPasswordSchema, formToObject(formData), async (input) => {
    await rateLimit("reset:ip", await clientIp(), 10, 3600);
    await rateLimit("reset:email", input.email, 3, 3600);
    const supabase = await createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(input.email, {
      redirectTo: `${publicEnv.siteUrl}/auth/confirm?next=/reset-password`,
    });
    if (error && error.status !== 429) console.error("[requestPasswordReset]", error.message);
    // Same answer whether or not the account exists.
    return {
      ok: true as const,
      data: undefined,
      message: "If an account exists for that email, we've sent a link to reset your password.",
    };
  });
}

export async function updatePassword(_prev: FormState, formData: FormData) {
  return runAction(resetPasswordSchema, formToObject(formData), async (input) => {
    const user = await getUser();
    if (!user) throw new UserFacingError("Your reset link has expired. Please request a new one.");
    const supabase = await createClient();
    const { error } = await supabase.auth.updateUser({ password: input.password });
    if (error) {
      if (error.code === "same_password") throw new UserFacingError("Choose a password different from your current one.");
      if (/password/i.test(error.message)) throw new UserFacingError(error.message);
      console.error("[updatePassword]", error.message);
      throw new UserFacingError("We couldn't update your password. Please try again.");
    }
    redirect("/dashboard?password=updated");
  });
}

export async function resendVerification(_prev: FormState, formData: FormData) {
  return runAction(resendVerificationSchema, formToObject(formData), async (input) => {
    await rateLimit("verify:email", input.email, 3, 3600);
    const supabase = await createClient();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: input.email,
      options: { emailRedirectTo: `${publicEnv.siteUrl}/auth/confirm?next=/onboarding` },
    });
    if (error && error.status !== 429) console.error("[resendVerification]", error.message);
    return { ok: true as const, data: undefined, message: "If that account still needs verifying, a new email is on its way." };
  });
}
