import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";

export const FOOTER_LINKS = [
  { href: "/help", label: "Help centre" },
  { href: "/contact", label: "Contact us" },
  { href: "/terms", label: "Terms of service" },
  { href: "/privacy", label: "Privacy policy" },
  { href: "/refunds", label: "Cancellation and refunds" },
];

export function PublicFooter() {
  return (
    <footer className="relative mx-auto flex max-w-6xl flex-col gap-3 px-6 py-8 text-sm text-ink-subtle sm:flex-row sm:items-center sm:justify-between">
      <span>© {new Date().getFullYear()} Quotexa</span>
      <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
        {FOOTER_LINKS.map((l) => <Link key={l.href} href={l.href} className="hover:text-navy-900">{l.label}</Link>)}
      </nav>
    </footer>
  );
}

/** Header and footer for public pages (help centre, legal, contact). */
export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" aria-label="Quotexa home"><Logo /></Link>
          <nav className="flex items-center gap-2">
            <Button asChild variant="ghost" className="hidden sm:inline-flex"><Link href="/help">Help</Link></Button>
            <Button asChild variant="ghost"><Link href="/login">Sign in</Link></Button>
            <Button asChild className="hidden sm:inline-flex"><Link href="/signup">Start free trial</Link></Button>
          </nav>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <div className="border-t border-line"><PublicFooter /></div>
    </div>
  );
}

/** Simple readable text column for help and legal pages. */
export function Prose({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-6 py-10 text-[15px] leading-7 text-ink [&_a]:font-medium [&_a]:text-brand-600 [&_a:hover]:underline [&_h1]:text-3xl [&_h1]:font-semibold [&_h1]:tracking-tight [&_h1]:text-navy-900 [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-navy-900 [&_h3]:mt-6 [&_h3]:font-semibold [&_h3]:text-navy-900 [&_li]:mt-1.5 [&_ol]:mt-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6">
      {children}
    </div>
  );
}
