import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Clock, Package, UserPlus, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { can } from "@/lib/permissions";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";

export const metadata: Metadata = { title: "Dashboard" };

const BANNERS: Record<string, { tone: "success" | "error"; text: string }> = {
  welcome: { tone: "success", text: "Your workspace is ready. Welcome to Quotexa!" },
  joined: { tone: "success", text: "You've joined the team." },
  denied: { tone: "error", text: "You don't have permission to open that page." },
  password: { tone: "success", text: "Your password has been updated." },
};

function daysUntil(iso: string) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - new Date().getTime()) / 86400000));
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, membership } = await requireOrg();
  const params = await searchParams;
  const banner = Object.keys(BANNERS).find((k) => params[k]);
  const supabase = await createClient();
  const org = membership.organizationId;

  // All figures below are counted from real records.
  const [members, products, invites, subscription] = await Promise.all([
    supabase.from("organization_members").select("id", { count: "exact", head: true }).eq("organization_id", org).eq("status", "active"),
    supabase.from("products").select("id", { count: "exact", head: true }).eq("organization_id", org).is("deleted_at", null),
    can(membership.role, "team.view")
      ? supabase.from("invitations").select("id", { count: "exact", head: true }).eq("organization_id", org).is("accepted_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString())
      : Promise.resolve({ count: null }),
    supabase.from("organization_subscriptions").select("status, trial_ends_at, plan:subscription_plans(name)").eq("organization_id", org).maybeSingle(),
  ]);

  const sub = subscription.data as { status: string; trial_ends_at: string | null; plan: { name: string } | null } | null;
  const trialDaysLeft = sub?.status === "trialing" && sub.trial_ends_at ? daysUntil(sub.trial_ends_at) : null;

  const stats = [
    { label: "Active team members", value: members.count ?? 0, icon: Users, href: can(membership.role, "team.view") ? "/settings/team" : null },
    { label: "Products and services", value: products.count ?? 0, icon: Package, href: null },
    ...(invites.count !== null ? [{ label: "Pending invitations", value: invites.count ?? 0, icon: UserPlus, href: "/settings/team" }] : []),
  ];

  return (
    <>
      {banner && <Alert tone={BANNERS[banner].tone} className="mb-6">{BANNERS[banner].text}</Alert>}
      <PageHeader
        title={`Good to see you, ${user.fullName.split(" ")[0] || "there"}`}
        description={membership.organizationName}
        actions={sub && (
          <Badge tone={sub.status === "trialing" ? "info" : sub.status === "active" ? "success" : "warning"} className="text-sm">
            {sub.plan?.name ?? "Plan"} · {trialDaysLeft !== null ? `trial, ${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left` : sub.status.replace("_", " ")}
          </Badge>
        )}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stats.map(({ label, value, icon: Icon, href }) => {
          const content = (
            <Card className="h-full transition-colors hover:border-brand-100">
              <CardContent className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-ink-muted">{label}</p>
                  <p className="tabular mt-1 text-2xl font-semibold text-navy-900">{value.toLocaleString("en-IN")}</p>
                </div>
                <Icon className="size-5 text-ink-subtle" aria-hidden />
              </CardContent>
            </Card>
          );
          return href ? <Link key={label} href={href}>{content}</Link> : <div key={label}>{content}</div>;
        })}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>What’s coming next</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm text-ink-muted sm:grid-cols-2">
          <p className="flex gap-2"><Clock className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden />Customers, the full product catalogue and live sales statistics arrive in the next release.</p>
          <p className="flex gap-2"><Clock className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden />Quotations with exact GST pricing and PDF downloads follow right after.</p>
          {can(membership.role, "team.invite") && (
            <Link href="/settings/team" className="flex items-center gap-1 font-medium text-brand-600 hover:underline sm:col-span-2">
              Invite your team now <ArrowRight className="size-4" aria-hidden />
            </Link>
          )}
        </CardContent>
      </Card>
    </>
  );
}
