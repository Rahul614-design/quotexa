import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignUpForm } from "@/features/auth/sign-up-form";
import { getUser } from "@/server/auth/session";
import { createClient } from "@/server/db/server";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const { invite } = await searchParams;
  if (await getUser()) redirect(invite ? `/invite/${invite}` : "/onboarding");

  let invitedEmail: string | undefined;
  let organizationName: string | undefined;
  if (invite) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("get_invitation_preview", { p_token: invite });
    const preview = Array.isArray(data) ? data[0] : undefined;
    if (preview?.state === "pending") {
      invitedEmail = preview.email;
      organizationName = preview.organization_name;
    }
  }

  return (
    <>
      <h1 className="text-2xl font-semibold text-navy-900">
        {organizationName ? `Join ${organizationName}` : "Start your free trial"}
      </h1>
      <p className="mb-6 mt-1 text-sm text-ink-muted">
        Already have an account? <Link href={invite ? `/login?next=/invite/${invite}` : "/login"} className="text-brand-600 hover:underline">Sign in</Link>
      </p>
      <SignUpForm invite={invitedEmail ? invite : undefined} defaultEmail={invitedEmail} />
    </>
  );
}
