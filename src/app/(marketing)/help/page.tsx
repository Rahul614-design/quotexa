import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PublicShell } from "@/components/layout/public-shell";
import { HELP_ARTICLES, HELP_CATEGORIES } from "@/content/help";
import { company } from "@/lib/company";

export const metadata: Metadata = { title: "Help centre", description: "How to set up Quotexa, send quotations, collect payments and manage your team." };

export default function HelpPage() {
  return (
    <PublicShell>
      <div className="mx-auto max-w-4xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight text-navy-900">Help centre</h1>
        <p className="mt-2 text-ink-muted">Short guides for everything in Quotexa. Can&apos;t find an answer? Email <a className="font-medium text-brand-600 hover:underline" href={`mailto:${company.supportEmail}`}>{company.supportEmail}</a>.</p>
        <div className="mt-8 grid gap-8">
          {HELP_CATEGORIES.map((cat) => {
            const articles = HELP_ARTICLES.filter((a) => a.category === cat);
            if (!articles.length) return null;
            return (
              <section key={cat}>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-subtle">{cat}</h2>
                <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
                  {articles.map((a) => (
                    <li key={a.slug}>
                      <Link href={`/help/${a.slug}`} className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-canvas">
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-navy-900">{a.title}</span>
                          <span className="mt-0.5 block text-sm text-ink-muted">{a.summary}</span>
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-ink-subtle" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </PublicShell>
  );
}
