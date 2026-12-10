import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { requirePlatformAdmin } from "@/server/auth/platform-admin";

export const metadata: Metadata = { title: { template: "%s · Quotexa Admin", default: "Quotexa Admin" }, robots: { index: false } };

const LINKS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/organizations", label: "Organizations" },
  { href: "/admin/plans", label: "Plans" },
  { href: "/admin/announcements", label: "Announcements" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePlatformAdmin();
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="border-b border-navy-800 bg-navy-950 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
          <span className="flex items-center gap-2 font-semibold"><ShieldAlert className="size-5 text-amber-400" /> Quotexa Admin</span>
          <nav className="flex flex-wrap gap-1 text-sm" aria-label="Admin">
            {LINKS.map((l) => <Link key={l.href} href={l.href} className="rounded-md px-2.5 py-1.5 text-slate-300 hover:bg-navy-800 hover:text-white">{l.label}</Link>)}
          </nav>
          <span className="ml-auto truncate text-xs text-slate-400">{user.email}</span>
          <Link href="/dashboard" className="text-sm text-slate-300 hover:text-white">Back to app</Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
