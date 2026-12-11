import Link from "next/link";
import { Logo } from "@/components/layout/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,520px)]">
      <aside className="hidden flex-col justify-between bg-navy-900 p-10 text-white lg:flex">
        <Link href="/" aria-label="Quotexa home"><Logo inverted /></Link>
        <div className="stagger max-w-md">
          <p className="text-2xl font-semibold leading-snug">Quotations to conversions. All in one place.</p>
          <p className="mt-3 text-sm text-white/70">
            Customers, catalogue, pricing, approvals, quotations and payments for growing Indian businesses.
          </p>
        </div>
        <p className="text-xs text-white/50">Your data is isolated per business and protected by row-level security.</p>
      </aside>
      <main className="flex items-center justify-center bg-white px-6 py-12">
        <div className="w-full max-w-sm animate-fade-up">
          <Link href="/" className="mb-8 inline-block lg:hidden" aria-label="Quotexa home"><Logo /></Link>
          {children}
        </div>
      </main>
    </div>
  );
}
