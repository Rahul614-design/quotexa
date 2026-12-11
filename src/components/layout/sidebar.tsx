"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Menu, X } from "lucide-react";
import { can, type OrgRole } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { LinkPending } from "@/components/motion/link-pending";
import { Logo } from "./logo";
import { NAV } from "./nav-config";

function NavLinks({ role, onNavigate }: { role: OrgRole; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-6 px-3" aria-label="Main">
      {NAV.map((group) => {
        const items = group.items.filter((i) => !i.permission || can(role, i.permission));
        if (items.length === 0) return null;
        return (
          <div key={group.label}>
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-white/40">{group.label}</p>
            <ul className="flex flex-col gap-0.5">
              {items.map(({ href, label, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors duration-150",
                        active ? "bg-white/10 font-medium text-white" : "text-white/70 hover:bg-white/5 hover:text-white",
                      )}
                    >
                      <Icon className="size-4 transition-transform duration-200 ease-out group-hover:scale-110" aria-hidden />
                      {label}
                      <LinkPending />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

export function Sidebar({ role, orgSwitcher }: { role: OrgRole; orgSwitcher: React.ReactNode }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 overflow-y-auto overscroll-contain bg-navy-900 py-5 lg:flex">
      <Link href="/dashboard" className="px-6" aria-label="Dashboard"><Logo inverted /></Link>
      <div className="px-3">{orgSwitcher}</div>
      <NavLinks role={role} />
    </aside>
  );
}

export function MobileNav({ role, orgSwitcher }: { role: OrgRole; orgSwitcher: React.ReactNode }) {
  const [open, setOpenState] = useState(false);
  // While closing, the drawer stays mounted until its slide-out animation ends.
  const [closing, setClosing] = useState(false);
  const setOpen = (next: boolean) => {
    if (next) {
      setClosing(false);
      setOpenState(true);
    } else if (open) {
      setClosing(true);
    }
  };
  const finishClose = () => {
    if (!closing) return;
    setClosing(false);
    setOpenState(false);
  };
  // Safety net in case the browser never fires animationend.
  useEffect(() => {
    if (!closing) return;
    const t = window.setTimeout(() => {
      setClosing(false);
      setOpenState(false);
    }, 400);
    return () => window.clearTimeout(t);
  }, [closing]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setClosing(true);
    window.addEventListener("keydown", onKey);
    // Stop the page behind the drawer from scrolling while it is open.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  return (
    <>
      <button type="button" className="rounded-lg p-2 text-ink-muted hover:bg-canvas lg:hidden" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}>
        <Menu className="size-5" />
      </button>
      {/* Rendered into <body>: the header's backdrop blur would otherwise trap
          this fixed-position drawer inside the 56px header bar. */}
      {open && createPortal(
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className={cn("absolute inset-0 bg-navy-950/50", closing ? "animate-overlay-out" : "animate-overlay-in")} onClick={() => setOpen(false)} />
          <div
            className={cn("absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col gap-6 overflow-y-auto bg-navy-900 py-5 shadow-2xl", closing ? "animate-drawer-out" : "animate-drawer-in")}
            onAnimationEnd={(e) => e.target === e.currentTarget && finishClose()}
          >
            <div className="flex items-center justify-between px-6">
              <Logo inverted />
              <button type="button" className="rounded-lg p-1.5 text-white/70 hover:bg-white/10" aria-label="Close menu" onClick={() => setOpen(false)}>
                <X className="size-5" />
              </button>
            </div>
            <div className="px-3">{orgSwitcher}</div>
            <NavLinks role={role} onNavigate={() => setOpen(false)} />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
