import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold text-navy-900">Reset your password</h1>
      <p className="mb-6 mt-1 text-sm text-ink-muted">Enter your email and we’ll send you a link to set a new password.</p>
      <ForgotPasswordForm />
      <p className="mt-6 text-sm"><Link href="/login" className="text-brand-600 hover:underline">Back to sign in</Link></p>
    </>
  );
}
