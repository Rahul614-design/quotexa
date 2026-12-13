"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

type NavigatorHints = Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };

/** True when this device should get the 3D scene; otherwise the page keeps its static look. */
function canRun3D() {
  const nav = navigator as NavigatorHints;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  if (!window.matchMedia("(min-width: 1024px)").matches) return false;
  if (nav.connection?.saveData) return false;
  if ((nav.deviceMemory ?? 8) < 4 || (nav.hardwareConcurrency ?? 8) < 4) return false;
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

/**
 * Floating 3D shapes behind the hero. three.js is downloaded only on laptop and
 * desktop screens (where the hero has two columns), after the page has finished loading and the browser is idle, so
 * it never slows the first paint or a click. Phones, slow connections and
 * people who prefer reduced motion keep the static background.
 */
export function HeroShapes({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!canRun3D()) return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    const hasIdle = typeof window.requestIdleCallback === "function";
    let idle = 0;
    const start = () => {
      const run = () => {
        import("./hero-shapes-scene").then(({ mountHeroShapes }) => {
          if (cancelled || !canvasRef.current) return;
          dispose = mountHeroShapes(canvasRef.current, () => setShown(true));
        }).catch(() => {
          // No 3D then; the page looks complete without it.
        });
      };
      idle = hasIdle ? window.requestIdleCallback(run, { timeout: 2500 }) : window.setTimeout(run, 400);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("load", start);
      if (hasIdle) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
      dispose?.();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={cn("pointer-events-none absolute inset-0 size-full transition-opacity duration-1000 ease-out", shown ? "opacity-100" : "opacity-0", className)}
    />
  );
}
