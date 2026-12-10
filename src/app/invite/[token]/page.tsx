import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AcceptInvitationForm } from "@/features/team/accept-invitation-form";
import { ROLE_LABELS, type OrgRole } from "@/lib/permissions";
import { getUser } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { signOut } from "@/server/actions/auth";

export const metadata: Metadata = { title: "Invitation" };

type Preview = { organization_name: string; email: string; role: OrgRole; expires_at: string; state: string };

const STATE_MESSAGES: Record<string, string> = {
  revoked: "This invitation was cancelled by the organization.",
  accepted: "This invitation has already been used.",
  expired: "This invitation has expired. Ask the person who invited you to send a new one.",
  unavailable: "This organization is not available right now.",
};

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_invitation_preview", { p_token: token });
  const preview = (Array.isArray(data) ? data[0] : null) as Preview | null;
  const user = await getUser();

  let body: React.ReactNode;
  if (!preview) {
    body = <Alert tone="error">This invitation link is not valid. Check that you copied the whole link.</Alert>;
  } else if (preview.state !== "pending") {
    body = <Alert tone="error">{STATE_MESSAGES[preview.state] ?? "This invitation can't be used."}</Alert>;
  } else if (!user) {
    body = (
      <div className="flex flex-col gap-3">
        <Button asChild size="lg"><Link href={`/signup?invite=${encodeURIComponent(token)}`}>Create an account to join</Link></Button>
        <Button asChild size="lg" variant="secondary"><Link href={`/login?next=${encodeURIComponent(`/invite/${token}`)}&email=${encodeURIComponent(preview.email)}`}>I already have an account</Link></Button>
      </div>
    );
  } else if (!user.emailVerified) {
    body = <Alert tone="info">Verify your email address first, then open this link again.</Alert>;
  } else if (user.email !== preview.email) {
    body = (
      <div className="flex flex-col gap-3">
        <Alert tone="error">
          This invitation is for <strong>{preview.email}</strong>, but you’re signed in as <strong>{user.email}</strong>.
        </Alert>
        <form action={signOut}><Button type="submit" variant="secondary" className="w-full">Sign out and switch account</Button></form>
      </div>
    );
  } else {
    body = <AcceptInvitationForm token={token} />;
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-canvas px-6 py-12">
      <Logo />
      <Card className="w-full max-w-md">
        <CardContent className="flex flex-col gap-5 py-8">
          {preview && (
            <div>
              <h1 className="text-xl font-semibold text-navy-900">Join {preview.organization_name}</h1>
              <p className="mt-1 text-sm text-ink-muted">
                You’ve been invited as <strong className="text-ink">{ROLE_LABELS[preview.role]}</strong> ({preview.email}).
              </p>
            </div>
          )}
          {body}
        </CardContent>
      </Card>
    </div>
  );
}
