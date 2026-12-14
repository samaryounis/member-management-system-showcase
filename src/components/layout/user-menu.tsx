"use client";

import { useRef } from "react";
import Link from "next/link";
import { ChevronDown, LogOut, UserRound } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { logoutAction } from "@/server/auth-actions";

export interface ShellUser {
  fullName: string;
  username: string;
  roleLabel: string;
  scopeLabel: string;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("");
}

export function UserMenu({ user }: { user: ShellUser }) {
  const logoutForm = useRef<HTMLFormElement>(null);

  return (
    <>
      {/* Kept outside the menu so the submit isn't lost when the menu closes. */}
      <form ref={logoutForm} action={logoutAction} className="hidden" />
      <DropdownMenu dir="rtl">
        <DropdownMenuTrigger className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Avatar className="h-8 w-8">
            <AvatarFallback className="bg-primary text-xs text-primary-foreground">{initials(user.fullName)}</AvatarFallback>
          </Avatar>
          <span className="hidden text-right leading-tight sm:block">
            <span className="block font-medium">{user.fullName}</span>
            <span className="block text-xs text-muted-foreground">{user.roleLabel}</span>
          </span>
          <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="font-normal">
            <p className="font-medium">{user.fullName}</p>
            <p className="text-xs text-muted-foreground" dir="ltr">
              {user.username}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {user.roleLabel} — {user.scopeLabel}
            </p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/account">
              <UserRound className="h-4 w-4" aria-hidden />
              حسابي وكلمة المرور
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            onSelect={() => logoutForm.current?.requestSubmit()}
          >
            <LogOut className="h-4 w-4" aria-hidden />
            تسجيل الخروج
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
