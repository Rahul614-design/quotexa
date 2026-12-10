import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { ResetPasswordForm } from "@/features/auth/reset-password-form";
import { getUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage() {
  const user = await getUser();
  return (
    <>
      <h1 className="text-2xl font-semibold text-navy-900">Choose a new password</h1>
      {user ? (
        <>
          <p className="mb-6 mt-1 text-sm text-ink-muted">For {user.email}</p>
          <ResetPasswordForm />
        </>
      ) : (
        <div className="mt-6 flex flex-col gap-4">
          <Alert tone="error">This reset link has expired or was already used.</Alert>
          <Link href="/forgot-password" className="text-sm text-brand-600 hover:underline">Request a new link</Link>
        </div>
      )}
    </>
  );
}
