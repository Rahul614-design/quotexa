"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const START = "quotexa:nav-start";

/** Call before a router.push/replace so the top loading bar shows straight away. */
export function startNavProgress() {
  window.dispatchEvent(new Event(START));
}

function isPlainLeftClick(e: MouseEvent) {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

/**
 * A thin bar across the top of the window that starts the moment a link is
 * clicked and finishes when the new page is on screen, so there is never a
 * pause where nothing seems to happen.
 */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [progress, setProgress] = useState<number | null>(null);
  const trickle = useRef<number | undefined>(undefined);
  const safety = useRef<number | undefined>(undefined);
  const hide = useRef<number | undefined>(undefined);

  useEffect(() => {
    const clear = () => {
      window.clearInterval(trickle.current);
      window.clearTimeout(safety.current);
      window.clearTimeout(hide.current);
    };
    const start = () => {
      clear();
      setProgress(8);
      // Creep towards 90% while waiting; the last stretch happens on arrival.
      trickle.current = window.setInterval(() => {
        setProgress((p) => (p === null ? p : Math.min(90, p + (90 - p) * 0.08)));
      }, 120);
      // Never leave the bar stuck if the page does not change after all.
      safety.current = window.setTimeout(() => window.dispatchEvent(new Event("quotexa:nav-done")), 12000);
    };
    const done = () => {
      clear();
      setProgress((p) => (p === null ? null : 100));
      hide.current = window.setTimeout(() => setProgress(null), 350);
    };
    const onClick = (e: MouseEvent) => {
      if (!isPlainLeftClick(e)) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || !a.href || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // A link to the page already open (or to an anchor on it) does not navigate.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (/\.(pdf|csv|xlsx?)$/i.test(url.pathname) || url.pathname.endsWith("/pdf") || url.pathname.endsWith("/export")) return;
      start();
    };
    // Capture phase: Next.js links cancel the native click before it bubbles.
    document.addEventListener("click", onClick, true);
    window.addEventListener(START, start);
    window.addEventListener("popstate", start);
    window.addEventListener("quotexa:nav-done", done);
    return () => {
      clear();
      document.removeEventListener("click", onClick, true);
      window.removeEventListener(START, start);
      window.removeEventListener("popstate", start);
      window.removeEventListener("quotexa:nav-done", done);
    };
  }, []);

  // The new page is here: finish the bar.
  useEffect(() => {
    window.dispatchEvent(new Event("quotexa:nav-done"));
  }, [pathname, search]);

  if (progress === null) return null;
  return (
    <div
      role="progressbar"
      aria-label="Loading page"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]"
    >
      <div
        className="nav-progress h-full origin-left bg-gradient-to-r from-brand-500 via-brand-600 to-sky-400 shadow-[0_0_10px_rgb(37_99_235/0.7)] transition-[transform,opacity] duration-300 ease-out"
        style={{ transform: `scaleX(${progress / 100})`, opacity: progress >= 100 ? 0 : 1 }}
      />
    </div>
  );
}
