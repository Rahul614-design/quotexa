"use client";

import Link from "next/link";
import { LogOut, ShieldAlert } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { initials } from "@/lib/utils";
import { signOut } from "@/server/actions/auth";

export function UserMenu({ name, email, platformAdmin = false }: { name: string; email: string; platformAdmin?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex size-9 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white hover:bg-navy-800" aria-label="Account menu">
        {initials(name || email)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="text-ink">
          <span className="block truncate text-sm font-medium">{name || "Your account"}</span>
          <span className="block truncate text-xs font-normal text-ink-muted">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {platformAdmin && (
          <DropdownMenuItem asChild>
            <Link href="/admin"><ShieldAlert /> Quotexa admin</Link>
          </DropdownMenuItem>
        )}
        <form action={signOut}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full"><LogOut /> Sign out</button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
