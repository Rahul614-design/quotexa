import { cn } from "@/lib/utils";

/**
 * Slowly drifting colour behind a section. The parent needs `relative`
 * (and its content `relative` too, so it sits above the colour).
 */
export function AuroraBackground({ className, grid = false, style }: { className?: string; grid?: boolean; style?: React.CSSProperties }) {
  return (
    <div aria-hidden className={cn("aurora", className)} style={style}>
      <span />
      <span />
      <span />
      {grid && <div className="dot-grid" />}
    </div>
  );
}
