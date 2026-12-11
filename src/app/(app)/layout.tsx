import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { NotificationBell } from "@/components/layout/notification-bell";
import { OrgSwitcher } from "@/components/layout/org-switcher";
import { MobileNav, Sidebar } from "@/components/layout/sidebar";
import { UserMenu } from "@/components/layout/user-menu";
import { AuroraBackground } from "@/components/motion/aurora";
import { isPlatformAdmin } from "@/server/auth/platform-admin";
import { getMemberships, requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { signedUrl } from "@/server/services/storage";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, membership } = await requireOrg();
  const memberships = await getMemberships();
  const supabase = await createClient();

  const [logoUrl, { data: notifications }, { data: profile }, { data: announcements }, platformAdmin] = await Promise.all([
    signedUrl("org-assets", membership.logoPath, 3600),
    supabase
      .from("notifications")
      .select("id, title, body, link, read_at, created_at")
      .eq("user_id", user.id)
      .eq("organization_id", membership.organizationId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase.from("profiles").select("full_name").eq("id", user.id).single(),
    // RLS returns only announcements that are live right now.
    supabase.from("platform_announcements").select("id, title, body, level").order("starts_at", { ascending: false }).limit(3),
    isPlatformAdmin(),
  ]);
  const tone = { info: "border-brand-100 bg-brand-50 text-brand-800", warning: "border-amber-200 bg-amber-50 text-amber-900", critical: "border-red-200 bg-red-50 text-red-800" } as Record<string, string>;

  const switcher = (
    <OrgSwitcher
      current={{ id: membership.organizationId, name: membership.organizationName, logoUrl, role: membership.role }}
      organizations={memberships.filter((m) => m.onboardingCompleted || m.organizationId === membership.organizationId).map((m) => ({ id: m.organizationId, name: m.organizationName, logoUrl: null, role: m.role }))}
    />
  );

  return (
    <div className="relative flex min-h-dvh">
      <AuroraBackground className="fixed! -z-10" style={{ ["--aurora-a" as string]: "rgb(59 130 246 / 0.10)", ["--aurora-b" as string]: "rgb(56 189 248 / 0.09)", ["--aurora-c" as string]: "rgb(99 102 241 / 0.07)" }} />
      <Sidebar role={membership.role} orgSwitcher={switcher} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="scroll-shadow sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-white/90 px-4 backdrop-blur sm:px-6">
          <MobileNav role={membership.role} orgSwitcher={switcher} />
          <div className="min-w-0 flex-1"><Breadcrumbs /></div>
          <NotificationBell
            items={(notifications ?? []).map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, readAt: n.read_at, createdAt: n.created_at }))}
          />
          <UserMenu name={profile?.full_name || user.fullName} email={user.email} platformAdmin={platformAdmin} />
        </header>
        {(announcements ?? []).map((a) => (
          <div key={a.id} role={a.level === "critical" ? "alert" : "status"} className={`border-b px-4 py-2 text-sm sm:px-6 ${tone[a.level] ?? tone.info}`}>
            <span className="font-semibold">{a.title}</span> <span className="whitespace-pre-line">{a.body}</span>
          </div>
        ))}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
