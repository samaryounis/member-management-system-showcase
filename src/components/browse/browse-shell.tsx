"use client";

import { useEffect, useState } from "react";
import { ListTree, PanelRightClose, PanelRightOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import type { BrowseTreeData } from "@/server/browse/queries";
import { BrowseTree } from "./browse-tree";

const COLLAPSED_KEY = "browse-tree-collapsed"; // UI preference only, no personal data

/**
 * Browse layout body (SPEC §7A): tree panel on the start side (right in RTL) beside the main area. The panel can be
 * collapsed (remembered in localStorage); on narrow screens it is a drawer opened from "المراكز والقرى".
 */
export function BrowseShell({ tree, children }: { tree: BrowseTreeData; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    setCollapsed(localStorage.getItem(COLLAPSED_KEY) === "1");
  }, []);
  const setAndRemember = (v: boolean) => {
    setCollapsed(v);
    localStorage.setItem(COLLAPSED_KEY, v ? "1" : "0");
  };

  return (
    <div className="flex items-start gap-6">
      {!collapsed && (
        <aside className="sticky top-20 hidden max-h-[calc(100vh-6rem)] w-72 shrink-0 overflow-y-auto rounded-xl border bg-card p-3 shadow-card lg:block print:hidden" data-browse-tree>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">المراكز والقرى</h2>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setAndRemember(true)} aria-label="إخفاء الشجرة">
              <PanelRightClose className="h-4 w-4" aria-hidden />
            </Button>
          </div>
          <BrowseTree data={tree} />
        </aside>
      )}

      <div className="min-w-0 flex-1 space-y-4">
        <div className={`flex gap-2 print:hidden ${collapsed ? "" : "lg:hidden"}`}>
          {collapsed && (
            <Button variant="outline" size="sm" className="hidden lg:inline-flex" onClick={() => setAndRemember(false)}>
              <PanelRightOpen className="h-4 w-4" aria-hidden />
              إظهار شجرة المراكز والقرى
            </Button>
          )}
          <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setDrawer(true)}>
            <ListTree className="h-4 w-4" aria-hidden />
            المراكز والقرى
          </Button>
        </div>
        {children}
      </div>

      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent side="right" className="w-80 overflow-y-auto">
          <SheetTitle>المراكز والقرى</SheetTitle>
          <SheetDescription className="sr-only">اختر مركزًا أو قرية لعرض أعضائها</SheetDescription>
          <div className="mt-4">
            <BrowseTree data={tree} onNavigate={() => setDrawer(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
