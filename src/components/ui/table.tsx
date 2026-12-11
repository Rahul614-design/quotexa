import { cn } from "@/lib/utils";

export function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={cn("w-full text-left text-sm", className)} {...props} />
    </div>
  );
}
export const THead = ({ className, ...p }: React.ComponentProps<"thead">) => <thead className={cn("border-b border-line bg-canvas/60 text-xs font-medium uppercase tracking-wide text-ink-muted", className)} {...p} />;
export const TBody = ({ className, ...p }: React.ComponentProps<"tbody">) => <tbody className={cn("rows-in divide-y divide-line", className)} {...p} />;
export const TR = ({ className, ...p }: React.ComponentProps<"tr">) => <tr className={cn("transition-colors duration-150 hover:bg-canvas/50", className)} {...p} />;
export const TH = ({ className, ...p }: React.ComponentProps<"th">) => <th scope="col" className={cn("whitespace-nowrap px-4 py-2.5 font-medium", className)} {...p} />;
export const TD = ({ className, ...p }: React.ComponentProps<"td">) => <td className={cn("px-4 py-3 align-middle [&.tabular]:whitespace-nowrap", className)} {...p} />;
