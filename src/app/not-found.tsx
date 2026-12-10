import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-canvas px-6 text-center">
      <Logo />
      <div>
        <h1 className="text-xl font-semibold text-navy-900">Page not found</h1>
        <p className="mt-1 text-sm text-ink-muted">The page you’re looking for doesn’t exist or you don’t have access to it.</p>
      </div>
      <Button asChild><Link href="/dashboard">Go to dashboard</Link></Button>
    </div>
  );
}
