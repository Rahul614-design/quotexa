import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { ResendVerificationForm } from "@/features/auth/resend-verification-form";
import { getUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Verify your email" };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const user = await getUser();
  if (user?.emailVerified) redirect("/onboarding");
  const { email } = await searchParams;
  const shownEmail = user?.email ?? email;
  return (
    <>
      <div className="mb-4 flex size-11 items-center justify-center rounded-full bg-brand-50 text-brand-600">
        <MailCheck className="size-5" aria-hidden />
      </div>
      <h1 className="text-2xl font-semibold text-navy-900">Check your inbox</h1>
      <p className="mb-6 mt-2 text-sm text-ink-muted">
        We sent a verification link to {shownEmail ? <strong className="text-ink">{shownEmail}</strong> : "your email address"}.
        Click it to activate your account. The link expires in 1 hour.
      </p>
      <ResendVerificationForm email={shownEmail} />
      <p className="mt-6 text-sm text-ink-muted">Wrong address? <Link href="/signup" className="text-brand-600 hover:underline">Sign up again</Link></p>
    </>
  );
}
