import { z } from "zod";
import { email, password, safeNextPath } from "./common";

export const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name").max(120),
  email,
  password,
  invite: z.string().trim().max(128).optional(),
  acceptTerms: z.literal("on", { error: "Please accept the terms to continue" }),
});

export const signInSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password").max(72),
  next: safeNextPath,
});

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z
  .object({ password, confirmPassword: z.string() })
  .refine((d) => d.password === d.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" });

export const resendVerificationSchema = z.object({ email });
