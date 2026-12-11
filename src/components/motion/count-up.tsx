"use client";

import { useEffect, useRef, useState } from "react";

const formatters = {
  inr: new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  int: new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }),
  percent: { format: (n: number) => `${n.toFixed(1)}%` },
};

/**
 * Counts a number up from zero when it first appears. The exact server
 * formatted text (`display`) is what's shown when it finishes, and what
 * screen readers get. Skipped when the person prefers reduced motion.
 */
export function CountUp({ value, display, kind = "int", duration = 900 }: { value: number; display: string; kind?: keyof typeof formatters; duration?: number }) {
  // The in-between text while counting; null shows the final text.
  const [counting, setCounting] = useState<string | null>(null);
  const frame = useRef(0);

  useEffect(() => {
    if (!Number.isFinite(value) || value === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const fmt = formatters[kind];
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setCounting(t < 1 ? fmt.format(value * eased) : null);
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame.current);
      setCounting(null);
    };
  }, [value, kind, duration]);

  return (
    <>
      <span aria-hidden>{counting ?? display}</span>
      <span className="sr-only">{display}</span>
    </>
  );
}
