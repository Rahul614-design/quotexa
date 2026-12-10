"use client";

import { Check, ChevronsUpDown, Plus } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { initials } from "@/lib/utils";
import { switchOrganization, startNewOrganization } from "@/server/actions/organization";

type Org = { id: string; name: string; logoUrl: string | null; role: string };

export function OrgSwitcher({ current, organizations }: { current: Org; organizations: Org[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-lg bg-white/5 px-3 py-2 text-left text-white hover:bg-white/10">
        <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white text-xs font-semibold text-navy-900">
          {current.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
            <img src={current.logoUrl} alt="" className="size-full object-contain" />
          ) : (
            initials(current.name)
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{current.name}</span>
          <span className="block truncate text-xs capitalize text-white/50">{current.role.replace("_", " ")}</span>
        </span>
        <ChevronsUpDown className="size-4 text-white/50" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel>Organizations</DropdownMenuLabel>
        {organizations.map((o) => (
          <form key={o.id} action={switchOrganization}>
            <input type="hidden" name="organizationId" value={o.id} />
            <DropdownMenuItem asChild>
              <button type="submit" className="w-full" disabled={o.id === current.id}>
                <span className="min-w-0 flex-1 truncate text-left">{o.name}</span>
                {o.id === current.id && <Check aria-label="Current" />}
              </button>
            </DropdownMenuItem>
          </form>
        ))}
        <DropdownMenuSeparator />
        <form action={startNewOrganization}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full"><Plus /> Create organization</button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
