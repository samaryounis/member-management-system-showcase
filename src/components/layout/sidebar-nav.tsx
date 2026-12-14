"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandLogo } from "@/components/common/brand-logo";
import { GOVERNORATE_NAME, PARTY_NAME } from "@/lib/constants";
import { isNavActive, type NavSection } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { NavIcon } from "./nav-icon";

export interface NavBadges {
  openCorrections: number;
}

/** Sidebar content (used in the fixed desktop sidebar and inside the mobile drawer). */
export function SidebarNav({
  sections,
  badges,
  onNavigate,
}: {
  sections: NavSection[];
  badges: NavBadges;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col border-e border-sidebar-border bg-sidebar text-sidebar-foreground">
      <div className="flex flex-col items-center border-b border-sidebar-border px-5 py-5 text-center">
        <BrandLogo height={84} priority />
        <p className="mt-3 text-base font-bold leading-snug">{PARTY_NAME}</p>
        <p className="mt-0.5 text-xs text-sidebar-muted">نظام العضوية — محافظة {GOVERNORATE_NAME}</p>
      </div>

      <nav aria-label="القائمة الرئيسية" className="flex-1 overflow-y-auto px-3 py-4">
        {sections.map((section, i) => (
          <div key={section.title ?? i} className={cn(i > 0 && "mt-6")}>
            {section.title && (
              <p className="mb-2 px-3 text-xs font-semibold text-sidebar-muted">{section.title}</p>
            )}
            <ul className="space-y-1">
              {section.items.map((item) => {
                const active = isNavActive(item.href, pathname);
                const count = item.badge ? badges[item.badge] : 0;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      data-nav={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-md border-s-[3px] px-3 py-2 text-sm transition-colors",
                        active
                          ? "border-sidebar-active-foreground bg-sidebar-active font-semibold text-sidebar-active-foreground"
                          : "border-transparent text-sidebar-foreground hover:bg-sidebar-hover",
                      )}
                    >
                      <NavIcon name={item.icon} className="h-4 w-4 shrink-0" />
                      <span className="flex-1">{item.label}</span>
                      {count > 0 && (
                        <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
                          {count.toLocaleString("ar-EG")}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}
