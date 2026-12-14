"use client";

import { useState } from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import type { NavSection } from "@/lib/navigation";
import { QuickSearch } from "./quick-search";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { SidebarNav, type NavBadges } from "./sidebar-nav";
import { UserMenu, type ShellUser } from "./user-menu";

/**
 * Logged-in layout: fixed white sidebar on the start side (right, RTL) from lg up;
 * below lg the sidebar opens as a drawer from the menu button.
 */
export function AppShell({
  user,
  search,
  sections,
  badges,
  children,
}: {
  user: ShellUser;
  /** what the quick search box offers */
  search: { canPhone: boolean; canNationalId: boolean };
  sections: NavSection[];
  badges: NavBadges;
  children: React.ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 lg:block print:hidden">
        <SidebarNav sections={sections} badges={badges} />
      </aside>

      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="right" className="w-72 border-0 p-0">
          <SheetTitle className="sr-only">القائمة الرئيسية</SheetTitle>
          <SheetDescription className="sr-only">روابط صفحات النظام</SheetDescription>
          <SidebarNav sections={sections} badges={badges} onNavigate={() => setDrawerOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="lg:ms-64 print:ms-0">
        <header className="sticky top-0 z-20 flex h-16 print:hidden items-center gap-3 border-b bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/80 lg:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="فتح القائمة"
            onClick={() => setDrawerOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </Button>

          <QuickSearch {...search} />

          <div className="ms-auto flex items-center gap-1">
            <ThemeToggle />
            <UserMenu user={user} />
          </div>
        </header>

        <main className="px-4 py-6 lg:px-8 print:p-0">{children}</main>
      </div>
    </div>
  );
}
