"use client";

import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Eye, IndianRupee, MessageCircle, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/*
 * A sample quotation shown in 3D next to the hero text. It lives through a
 * quotation's journey on a loop (approved, sent, viewed, accepted, paid) and
 * leans towards the pointer. Pure CSS 3D and a small timer, so it is cheap
 * on phones too. With reduced motion it shows the finished state, still.
 */

const items = [
  { name: "Modular kitchen, base units", qty: "8 nos", amount: "1,12,000" },
  { name: "Wardrobe, 8 ft sliding", qty: "2 nos", amount: "68,400" },
  { name: "Installation & hardware", qty: "1 lot", amount: "18,500" },
];

// Stage at which each part of the story appears.
const STAGE = { approved: 1, sent: 2, viewed: 3, accepted: 4, paid: 5 } as const;
const LAST = 5;
const STEP_MS = 1500;
const HOLD_MS = 3500;

const statusLabel = ["Draft", "Approved", "Sent", "Viewed", "Accepted", "Accepted"];

export function HeroQuote({ className }: { className?: string }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState(0);

  // The story loop, paused while off screen or in a background tab.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // Show the finished quotation, still.
      const t = window.setTimeout(() => setStage(LAST), 0);
      return () => window.clearTimeout(t);
    }
    let timer = 0;
    let visible = true;
    let current = 0;
    const tick = () => {
      current = current >= LAST ? 0 : current + 1;
      setStage(current);
      schedule();
    };
    const schedule = () => {
      window.clearTimeout(timer);
      if (visible && document.visibilityState === "visible") timer = window.setTimeout(tick, current >= LAST ? HOLD_MS : current === 0 ? 900 : STEP_MS);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      schedule();
    });
    io.observe(root);
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      window.clearTimeout(timer);
      io.disconnect();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, []);

  // Lean towards the pointer (mouse and trackpad only), eased with one rAF loop.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const target = { x: 0, y: 0 };
    const now = { x: 0, y: 0 };
    let raf = 0;
    const step = () => {
      now.x += (target.x - now.x) * 0.08;
      now.y += (target.y - now.y) * 0.08;
      root.style.setProperty("--lean-x", now.x.toFixed(4));
      root.style.setProperty("--lean-y", now.y.toFixed(4));
      raf = Math.abs(target.x - now.x) + Math.abs(target.y - now.y) > 0.001 ? requestAnimationFrame(step) : 0;
    };
    const onMove = (e: PointerEvent) => {
      target.x = Math.max(-1, Math.min(1, (e.clientX / window.innerWidth) * 2 - 1));
      target.y = Math.max(-1, Math.min(1, (e.clientY / window.innerHeight) * 2 - 1));
      if (!raf) raf = requestAnimationFrame(step);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  const at = (s: number) => stage >= s;

  return (
    <div ref={rootRef} aria-hidden className={cn("hero-quote", className)}>
      <div className="hero-quote-float">
        <div className="hero-quote-stage">
          {/* The quotation itself */}
          <div className="hero-quote-card relative rounded-2xl border border-white/70 bg-white/95 p-5 text-left shadow-[0_30px_60px_-20px_rgb(11_27_63/0.35),0_12px_24px_-12px_rgb(11_27_63/0.2)] sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-ink-subtle">Quotation</p>
                <p className="mt-0.5 font-semibold text-navy-900">QT/2026-27/0042</p>
                <p className="text-xs text-ink-muted">Mehta Residence · Pune</p>
              </div>
              <span
                key={statusLabel[stage]}
                className={cn(
                  "animate-pop-in rounded-full px-2.5 py-1 text-xs font-medium transition-colors duration-300",
                  at(STAGE.accepted) ? "bg-emerald-50 text-emerald-700" : at(STAGE.approved) ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-600",
                )}
              >
                {statusLabel[stage]}
              </span>
            </div>

            <div className="mt-4 divide-y divide-line border-y border-line text-[13px]">
              {items.map((it) => (
                <div key={it.name} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate text-navy-900">{it.name}</span>
                  <span className="shrink-0 text-ink-subtle">{it.qty}</span>
                  <span className="tabular w-20 shrink-0 text-right font-medium text-navy-900">₹{it.amount}</span>
                </div>
              ))}
            </div>

            <dl className="mt-3 grid gap-1 text-[13px]">
              <div className="flex justify-between text-ink-muted"><dt>Discount (5%)</dt><dd className="tabular">−₹9,945</dd></div>
              <div className="flex justify-between text-ink-muted"><dt>GST 18%</dt><dd className="tabular">₹34,012</dd></div>
              <div className="mt-1 flex justify-between text-base font-semibold text-navy-900"><dt>Total</dt><dd className="tabular">₹2,22,967</dd></div>
            </dl>

            <div className="mt-4">
              <div className="flex justify-between text-[11px] text-ink-muted">
                <span>Paid</span>
                <span className="tabular">{at(STAGE.paid) ? "₹75,000 of ₹2,22,967" : "₹0"}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-1000 ease-out" style={{ width: at(STAGE.paid) ? "34%" : "0%" }} />
              </div>
            </div>

            {/* Accepted stamp */}
            <div className={cn("hero-quote-stamp", at(STAGE.accepted) && "is-on")}>
              <BadgeCheck className="size-4" /> Accepted
            </div>
          </div>

          {/* Status chips floating in front of the card */}
          <Chip on={at(STAGE.approved)} className="-left-4 -top-4 sm:-left-12" depth={70} icon={<ShieldCheck className="size-4 text-brand-600" />}>
            Approved by owner
          </Chip>
          <Chip on={at(STAGE.sent)} className="-right-4 top-24 sm:-right-14" depth={110} icon={<MessageCircle className="size-4 text-emerald-600" />}>
            Sent on WhatsApp
          </Chip>
          <Chip on={at(STAGE.viewed)} className="-left-6 bottom-8 sm:-left-24" depth={90} icon={<Eye className="size-4 text-indigo-600" />}>
            <span className="relative mr-1 inline-flex size-2"><span className="absolute inset-0 animate-ping rounded-full bg-indigo-400 opacity-75" /><span className="relative size-2 rounded-full bg-indigo-500" /></span>
            Viewed by customer
          </Chip>
          <Chip on={at(STAGE.paid)} className="-bottom-5 -right-2 sm:-right-10" depth={130} icon={<IndianRupee className="size-4 text-amber-600" />}>
            Advance ₹75,000 received
          </Chip>
        </div>
      </div>
    </div>
  );
}

function Chip({ on, className, depth, icon, children }: { on: boolean; className: string; depth: number; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={cn("hero-quote-chip", on && "is-on", className)} style={{ "--z": `${depth}px` } as React.CSSProperties}>
      <span className="flex items-center gap-2 whitespace-nowrap rounded-full border border-line bg-white/95 px-3 py-1.5 text-xs font-medium text-navy-900 shadow-[0_12px_28px_-10px_rgb(11_27_63/0.35)] sm:text-[13px]">
        {icon}
        {children}
      </span>
    </div>
  );
}
