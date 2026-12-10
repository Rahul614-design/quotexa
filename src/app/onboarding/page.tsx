import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AddressStep } from "@/features/onboarding/address-step";
import { BusinessDetailsStep } from "@/features/onboarding/business-details-step";
import { CategoryStep } from "@/features/onboarding/category-step";
import { FinishStep } from "@/features/onboarding/finish-step";
import { LogoStep } from "@/features/onboarding/logo-step";
import { ProductsStep } from "@/features/onboarding/products-step";
import { ONBOARDING_STEPS, type OnboardingOrg } from "@/features/onboarding/steps";
import { TeamStep } from "@/features/onboarding/team-step";
import { assignableRoles, can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { getActiveMembership, requireUser } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { signOut } from "@/server/actions/auth";
import { signedUrl } from "@/server/services/storage";

export const metadata: Metadata = { title: "Set up your business" };

const DESCRIPTIONS: Record<number, string> = {
  1: "Tell us about your business. You can change this any time.",
  2: "Your logo appears on quotations, PDFs and the customer portal.",
  3: "Used on quotations and to calculate GST correctly.",
  4: "Helps us tailor Quotexa to how your business sells.",
  5: "Add a few products or services you quote often. You can skip this.",
  6: "Invite colleagues to create quotations with you. You can skip this.",
  7: "Your workspace is ready.",
};

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string; new?: string; missing?: string }> }) {
  const user = await requireUser("/onboarding");
  const params = await searchParams;
  const creatingNew = params.new === "1";
  const membership = creatingNew ? null : await getActiveMembership();

  if (membership?.onboardingCompleted && !creatingNew) redirect("/dashboard");

  // Members who aren't owner/admin can't complete setup for their organization.
  if (membership && !can(membership.role, "org.update")) {
    return (
      <Shell>
        <Card>
          <CardContent className="flex flex-col gap-4 py-8">
            <h1 className="text-xl font-semibold text-navy-900">{membership.organizationName} is still being set up</h1>
            <p className="text-sm text-ink-muted">Your organization’s owner hasn’t finished setting up Quotexa yet. Check back soon.</p>
            <form action={signOut}><button className="text-sm text-brand-600 hover:underline">Sign out</button></form>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  let org: OnboardingOrg | null = null;
  let maxUsers: number | null = null;
  let productCount = 0;
  let inviteCount = 0;
  if (membership) {
    const supabase = await createClient();
    const [{ data }, { data: limit }, { count: pc }, { count: ic }] = await Promise.all([
      supabase.from("organizations").select("id, name, legal_name, email, phone, website, logo_path, address_line1, address_line2, city, state_code, postal_code, gstin, pan, business_category, onboarding_step").eq("id", membership.organizationId).single(),
      supabase.rpc("org_plan_limit", { p_org: membership.organizationId, p_key: "max_users" }),
      supabase.from("products").select("id", { count: "exact", head: true }).eq("organization_id", membership.organizationId),
      supabase.from("invitations").select("id", { count: "exact", head: true }).eq("organization_id", membership.organizationId).is("revoked_at", null),
    ]);
    if (data) {
      org = { ...data, logo_url: await signedUrl("org-assets", data.logo_path) } as OnboardingOrg;
    }
    maxUsers = typeof limit === "number" ? limit : null;
    productCount = pc ?? 0;
    inviteCount = ic ?? 0;
  }

  const reached = org?.onboarding_step ?? 1;
  const requested = Number.parseInt(params.step ?? "", 10);
  const step = creatingNew || !org ? 1 : Number.isFinite(requested) && requested >= 1 && requested <= reached ? requested : reached;
  const meta = ONBOARDING_STEPS[step - 1];

  return (
    <Shell backToDashboard={creatingNew}>
      <nav aria-label="Setup progress" className="mb-6">
        <ol className="flex items-center gap-1.5">
          {ONBOARDING_STEPS.map((s) => {
            const done = s.n < reached || (s.n < step);
            const current = s.n === step;
            const reachable = org && s.n <= reached && !creatingNew;
            const dot = (
              <span className={cn("flex size-7 items-center justify-center rounded-full text-xs font-semibold", current ? "bg-brand-600 text-white" : done ? "bg-navy-900 text-white" : "bg-white text-ink-subtle ring-1 ring-line")}>
                {done && !current ? <Check className="size-3.5" aria-hidden /> : s.n}
              </span>
            );
            return (
              <li key={s.n} className="flex flex-1 items-center gap-1.5 last:flex-none">
                {reachable && !current ? <Link href={`/onboarding?step=${s.n}`} aria-label={`Step ${s.n}: ${s.title}`}>{dot}</Link> : <span aria-current={current ? "step" : undefined} aria-label={`Step ${s.n}: ${s.title}`}>{dot}</span>}
                {s.n < 7 && <span className={cn("h-px flex-1", s.n < reached ? "bg-navy-900" : "bg-line")} />}
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-xs text-ink-muted">Step {step} of 7 · {meta.title}</p>
      </nav>

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">{step === 7 ? `Welcome to Quotexa, ${user.fullName.split(" ")[0] || "there"}` : meta.title}</CardTitle>
          <CardDescription>{DESCRIPTIONS[step]}</CardDescription>
        </CardHeader>
        <CardContent>
          {params.missing === "1" && <Alert tone="error" className="mb-4">Please complete this step before finishing.</Alert>}
          {step === 1 && <BusinessDetailsStep org={org} creating={!org} />}
          {step === 2 && org && <LogoStep currentUrl={org.logo_url} />}
          {step === 3 && org && <AddressStep org={org} />}
          {step === 4 && org && <CategoryStep current={org.business_category} />}
          {step === 5 && <ProductsStep />}
          {step === 6 && membership && <TeamStep assignable={assignableRoles(membership.role)} maxUsers={maxUsers} />}
          {step === 7 && org && (
            <FinishStep
              summary={[
                { label: "Business details", done: true },
                { label: "Logo uploaded", done: Boolean(org.logo_url) },
                { label: "Address and GST", done: Boolean(org.address_line1) },
                { label: "Business category", done: Boolean(org.business_category) },
                { label: `${productCount} product${productCount === 1 ? "" : "s"} added`, done: productCount > 0 },
                { label: `${inviteCount} teammate${inviteCount === 1 ? "" : "s"} invited`, done: inviteCount > 0 },
              ]}
            />
          )}
        </CardContent>
      </Card>
      {step > 1 && step < 7 && org && (
        <p className="mt-4 text-sm"><Link href={`/onboarding?step=${step - 1}`} className="text-ink-muted hover:text-ink">← Back</Link></p>
      )}
    </Shell>
  );
}

function Shell({ children, backToDashboard = false }: { children: React.ReactNode; backToDashboard?: boolean }) {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="flex items-center justify-between gap-4 px-4 py-5 sm:px-6">
        <Logo />
        <div className="flex items-center gap-4">
          {/* Someone adding a second business can go back without finishing. */}
          {backToDashboard && <Link href="/dashboard" className="text-sm text-ink-muted hover:text-ink">Back to dashboard</Link>}
          <form action={signOut}><button className="text-sm text-ink-muted hover:text-ink">Sign out</button></form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl px-4 pb-16 pt-4 sm:px-6">{children}</main>
    </div>
  );
}
