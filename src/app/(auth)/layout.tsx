import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { AuroraBackground } from "@/components/motion/aurora";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,520px)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-navy-900 p-10 text-white lg:flex">
        <AuroraBackground style={{ ["--aurora-a" as string]: "rgb(59 130 246 / 0.45)", ["--aurora-b" as string]: "rgb(56 189 248 / 0.30)", ["--aurora-c" as string]: "rgb(129 140 248 / 0.30)" }} />
        <Link href="/" aria-label="Quotexa home" className="relative"><Logo inverted /></Link>
        <div className="stagger relative max-w-md">
          <p className="text-2xl font-semibold leading-snug">Quotations to conversions. All in one place.</p>
          <p className="mt-3 text-sm text-white/70">
            Customers, catalogue, pricing, approvals, quotations and payments for growing Indian businesses.
          </p>
        </div>
        <p className="relative text-xs text-white/50">Your data is isolated per business and protected by row-level security.</p>
      </aside>
      <main className="relative flex items-center justify-center overflow-hidden bg-white px-6 py-12">
        <AuroraBackground className="lg:hidden" />
        <div className="relative w-full max-w-sm animate-fade-up">
          <Link href="/" className="mb-8 inline-block lg:hidden" aria-label="Quotexa home"><Logo /></Link>
          {children}
        </div>
      </main>
    </div>
  );
}
