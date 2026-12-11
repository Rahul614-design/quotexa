import Link from "next/link";
import { ArrowRight, BadgeIndianRupee, CheckCircle2, FileText, ShieldCheck, Users } from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import { AuroraBackground } from "@/components/motion/aurora";

const features = [
  { icon: FileText, title: "Professional quotations", body: "Branded PDF quotations with GST, discounts and charges calculated exactly." },
  { icon: ShieldCheck, title: "Pricing you control", body: "Discount rules, minimum margins and approvals before anything reaches a customer." },
  { icon: Users, title: "Built for your team", body: "Owners, admins, managers and sales executives each see what they need." },
  { icon: BadgeIndianRupee, title: "From quote to payment", body: "Customers accept online; you track advances, part-payments and balances." },
];

export default function LandingPage() {
  return (
    <div className="relative min-h-dvh overflow-x-clip bg-white">
      <AuroraBackground grid className="h-[52rem]" />
      <header className="relative mx-auto flex max-w-6xl animate-fade-in items-center justify-between px-6 py-5">
        <Logo />
        <nav className="flex items-center gap-2">
          <Button asChild variant="ghost"><Link href="/login">Sign in</Link></Button>
          <Button asChild><Link href="/signup">Start free trial</Link></Button>
        </nav>
      </header>

      <main className="relative">
        <section className="stagger mx-auto max-w-6xl px-6 pb-20 pt-16 sm:pt-24">
          <p className="text-sm font-medium text-brand-600">For interior, kitchen, furniture, solar and project businesses</p>
          <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight text-navy-900 sm:text-5xl">
            Quotations to conversions. All in one place.
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-ink-muted">
            Replace spreadsheets, WhatsApp threads and manual registers with one system for customers, pricing,
            approvals, quotations and payments.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg"><Link href="/signup" className="group">Start your free trial <ArrowRight className="transition-transform duration-200 group-hover:translate-x-0.5" /></Link></Button>
            <Button asChild size="lg" variant="secondary"><Link href="/login">Sign in</Link></Button>
          </div>
          <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-muted">
            {["14-day trial", "No card required", "GST-ready"].map((t) => (
              <li key={t} className="flex items-center gap-1.5"><CheckCircle2 className="size-4 text-emerald-600" aria-hidden />{t}</li>
            ))}
          </ul>
        </section>

        <section className="border-t border-line bg-canvas">
          <div className="mx-auto grid max-w-6xl gap-6 px-6 py-16 sm:grid-cols-2 lg:grid-cols-4">
            {features.map(({ icon: Icon, title, body }) => (
              <div key={title} className="reveal group -m-3 rounded-card p-3 transition-[background-color,box-shadow,transform] duration-200 ease-out hover:-translate-y-0.5 hover:bg-white hover:shadow-card">
                <Icon className="size-5 text-brand-600 transition-transform duration-200 group-hover:scale-110" aria-hidden />
                <h2 className="mt-3 font-semibold text-navy-900">{title}</h2>
                <p className="mt-1 text-sm text-ink-muted">{body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="relative mx-auto max-w-6xl px-6 py-8 text-sm text-ink-subtle">© {new Date().getFullYear()} Quotexa</footer>
    </div>
  );
}
