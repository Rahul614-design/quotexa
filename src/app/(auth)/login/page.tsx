import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { SignInForm } from "@/features/auth/sign-in-form";
import { getUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; email?: string }> }) {
  const { next, error, email } = await searchParams;
  if (await getUser()) redirect(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
  return (
    <>
      <h1 className="text-2xl font-semibold text-navy-900">Sign in to Quotexa</h1>
      <p className="mb-6 mt-1 text-sm text-ink-muted">
        New here? <Link href={next ? `/signup?next=${encodeURIComponent(next)}` : "/signup"} className="text-brand-600 hover:underline">Create an account</Link>
      </p>
      {error === "link_expired" && <Alert tone="error" className="mb-4">That link has expired or was already used. Please try again.</Alert>}
      <SignInForm next={next} defaultEmail={email} />
    </>
  );
}
