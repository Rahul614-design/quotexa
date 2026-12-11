"use client";

import { useEffect } from "react";

/**
 * One listener for the whole app: pressing anything marked data-ripple
 * sends a soft circle out from the point that was pressed.
 */
export function Ripple() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onDown = (e: PointerEvent) => {
      if (reduce.matches || e.button !== 0) return;
      const host = (e.target as Element | null)?.closest?.<HTMLElement>("[data-ripple]");
      if (!host || host.matches(":disabled, [aria-disabled=true]")) return;
      const rect = host.getBoundingClientRect();
      const size = Math.hypot(rect.width, rect.height) * 2;
      const dot = document.createElement("span");
      dot.className = "ripple";
      dot.style.width = dot.style.height = `${size}px`;
      dot.style.left = `${e.clientX - rect.left - size / 2}px`;
      dot.style.top = `${e.clientY - rect.top - size / 2}px`;
      dot.setAttribute("aria-hidden", "true");
      host.appendChild(dot);
      dot.addEventListener("animationend", () => dot.remove(), { once: true });
      window.setTimeout(() => dot.remove(), 1000);
    };
    document.addEventListener("pointerdown", onDown, { passive: true });
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);
  return null;
}
