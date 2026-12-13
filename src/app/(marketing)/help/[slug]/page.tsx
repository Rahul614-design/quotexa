import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lightbulb } from "lucide-react";
import { Prose, PublicShell } from "@/components/layout/public-shell";
import { findArticle, HELP_ARTICLES, type HelpBlock } from "@/content/help";
import { company } from "@/lib/company";

export function generateStaticParams() {
  return HELP_ARTICLES.map((a) => ({ slug: a.slug }));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = findArticle((await params).slug);
  return a ? { title: `${a.title} · Help`, description: a.summary } : {};
}

function Block({ b }: { b: HelpBlock }) {
  if ("p" in b) return <p>{b.p}</p>;
  if ("steps" in b) return <ol>{b.steps.map((s) => <li key={s}>{s}</li>)}</ol>;
  if ("list" in b) return <ul>{b.list.map((s) => <li key={s}>{s}</li>)}</ul>;
  return (
    <p className="!mt-5 flex gap-3 rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 text-sm leading-6">
      <Lightbulb className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden />
      <span>{b.tip}</span>
    </p>
  );
}

export default async function HelpArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const a = findArticle((await params).slug);
  if (!a) notFound();
  const related = HELP_ARTICLES.filter((x) => x.category === a.category && x.slug !== a.slug);
  return (
    <PublicShell>
      <Prose>
        <Link href="/help" className="inline-flex items-center gap-1 text-sm"><ArrowLeft className="size-4" aria-hidden /> Help centre</Link>
        <p className="!mt-6 text-sm font-medium text-brand-600">{a.category}</p>
        <h1 className="!mt-1">{a.title}</h1>
        <p className="text-ink-muted">{a.summary}</p>
        {a.sections.map((s, i) => (
          <section key={s.heading ?? i}>
            {s.heading && <h2>{s.heading}</h2>}
            {s.blocks.map((b, j) => <Block key={j} b={b} />)}
          </section>
        ))}
        <hr className="mt-12 border-line" />
        {related.length > 0 && (
          <>
            <h3>Related</h3>
            <ul>{related.map((r) => <li key={r.slug}><Link href={`/help/${r.slug}`}>{r.title}</Link></li>)}</ul>
          </>
        )}
        <p className="text-sm text-ink-muted">Still stuck? Email <a href={`mailto:${company.supportEmail}`}>{company.supportEmail}</a> and we&apos;ll help.</p>
      </Prose>
    </PublicShell>
  );
}
