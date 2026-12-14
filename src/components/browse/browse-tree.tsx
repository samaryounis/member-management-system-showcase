"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { ChevronDown, ChevronLeft, Landmark, LayoutGrid, MapPin, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { normalizeArabic } from "@/lib/arabic";
import { formatNumber } from "@/lib/format";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import { cn } from "@/lib/utils";
import type { BrowseTreeData } from "@/server/browse/queries";

/**
 * Tree panel (SPEC §7A): centers ▸ villages with member counts. Nodes are plain <Link>s inside the browse layout,
 * so clicking one swaps only the main area: this component stays mounted and keeps its expanded state.
 * The current node comes from the route params; its center is expanded automatically.
 */
export function BrowseTree({ data, onNavigate }: { data: BrowseTreeData; onNavigate?: () => void }) {
  const params = useParams<{ centerId?: string; villageId?: string }>();
  const pathname = usePathname();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(params.centerId ? [params.centerId] : []));
  const [filter, setFilter] = useState("");

  // Auto-expand the center of the page we navigated to (keeps the others as the user left them).
  useEffect(() => {
    if (params.centerId) setExpanded((s) => (s.has(params.centerId!) ? s : new Set(s).add(params.centerId!)));
  }, [params.centerId]);

  const needle = normalizeArabic(filter);
  const visible = useMemo(() => {
    if (!needle) return data.centers.map((c) => ({ center: c, villages: c.villages, forced: false }));
    return data.centers
      .map((c) => {
        const centerHit = normalizeArabic(c.name).includes(needle);
        const villages = centerHit ? c.villages : c.villages.filter((v) => normalizeArabic(v.name).includes(needle));
        return { center: c, villages, forced: !centerHit && villages.length > 0, hit: centerHit || villages.length > 0 };
      })
      .filter((x) => x.hit);
  }, [data.centers, needle]);

  const isCurrent = (href: string) => pathname === href;
  const toggle = (key: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  const node = (href: string, label: React.ReactNode, count: number, icon: React.ReactNode, depth: 0 | 1) => (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={isCurrent(href) ? "page" : undefined}
      className={cn(
        "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted",
        depth === 1 && "text-[13px]",
        isCurrent(href) && "bg-primary-soft font-semibold text-primary",
      )}
      data-tree-node={href}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="shrink-0 rounded-full bg-muted px-2 text-xs tabular-nums text-muted-foreground">{formatNumber(count)}</span>
    </Link>
  );

  const noCenterHit = data.noCenter && (!needle || normalizeArabic(NO_CENTER_LABEL).includes(needle));

  return (
    <nav aria-label="شجرة المراكز والقرى" className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="بحث في الشجرة"
          aria-label="بحث في الشجرة"
          maxLength={50}
          className="h-9 ps-8 text-sm"
        />
      </div>

      <ul className="space-y-0.5" role="tree">
        <li role="treeitem" aria-selected={isCurrent("/browse")}>
          {node("/browse", "كل المراكز", data.centers.reduce((n, c) => n + c.total, 0) + (data.noCenter?.total ?? 0), <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden />, 0)}
        </li>
        {noCenterHit && (
          <li role="treeitem" aria-selected={isCurrent("/browse/none/members")}>
            {node("/browse/none/members", NO_CENTER_LABEL, data.noCenter!.total, <Landmark className="h-4 w-4 shrink-0" aria-hidden />, 0)}
          </li>
        )}
        {visible.map(({ center: c, villages, forced }) => {
          const key = String(c.id);
          const open = forced || !!needle || expanded.has(key);
          return (
            <li key={c.id} role="treeitem" aria-expanded={open} aria-selected={isCurrent(`/browse/${c.id}/members`)}>
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={() => toggle(key)}
                  aria-label={open ? `طي قرى ${c.name}` : `عرض قرى ${c.name}`}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted"
                >
                  {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronLeft className="h-4 w-4" aria-hidden />}
                </button>
                {node(`/browse/${c.id}/members`, c.name, c.total, null, 0)}
              </div>
              {open && (
                <ul role="group" className="ms-7 space-y-0.5 border-s ps-2">
                  {villages.map((v) => (
                    <li key={v.id} role="treeitem" aria-selected={isCurrent(`/browse/${c.id}/${v.id}`)}>
                      {node(`/browse/${c.id}/${v.id}`, v.name, v.total, <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />, 1)}
                    </li>
                  ))}
                  {!needle && (
                    <li role="treeitem" aria-selected={isCurrent(`/browse/${c.id}/none`)}>
                      {node(`/browse/${c.id}/none`, <span className="text-muted-foreground">بدون قرية محددة</span>, c.noVillage, null, 1)}
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
        {needle && visible.length === 0 && !noCenterHit && <li className="px-2 py-3 text-sm text-muted-foreground">لا توجد نتائج.</li>}
      </ul>
    </nav>
  );
}
