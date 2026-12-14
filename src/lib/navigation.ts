/**
 * Sidebar items. Each item names the permission it needs; the shell shows only allowed items,
 * and every page checks the same permission on the server (typing the URL gives /forbidden).
 */
import { hasPermission, type Permission, type SessionUser } from "./permissions";

export type NavIcon =
  | "dashboard"
  | "members"
  | "search"
  | "browse"
  | "activities"
  | "reports"
  | "import"
  | "corrections"
  | "centers"
  | "villages"
  | "origins"
  | "positions"
  | "committees"
  | "committeeRoles"
  | "users"
  | "audit";

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  permission: Permission;
  /** Show the open correction requests count next to the label. */
  badge?: "openCorrections";
}

export interface NavSection {
  title: string | null;
  items: NavItem[];
}

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    title: null,
    items: [
      { href: "/", label: "لوحة التحكم", icon: "dashboard", permission: "dashboard.view" },
      { href: "/members", label: "الأعضاء", icon: "members", permission: "member.view" },
      { href: "/search", label: "البحث المتقدم", icon: "search", permission: "member.view" },
      { href: "/browse", label: "المراكز والقرى", icon: "browse", permission: "member.view" },
      { href: "/activities", label: "الفعاليات والمؤتمرات", icon: "activities", permission: "activity.view" },
      { href: "/reports", label: "التقارير", icon: "reports", permission: "report.view" },
      { href: "/import", label: "إضافة أعضاء من ملف", icon: "import", permission: "import.run" },
      { href: "/corrections", label: "طلبات التصحيح", icon: "corrections", permission: "correction.handle", badge: "openCorrections" },
    ],
  },
  {
    title: "الإعدادات",
    items: [
      { href: "/settings/centers", label: "المراكز", icon: "centers", permission: "settings.manage" },
      { href: "/settings/villages", label: "القرى / الوحدات الحزبية", icon: "villages", permission: "settings.manage" },
      { href: "/settings/positions", label: "المناصب الحزبية", icon: "positions", permission: "settings.manage" },
      { href: "/settings/committees", label: "الأمانات النوعية", icon: "committees", permission: "settings.manage" },
      { href: "/settings/committee-roles", label: "الأدوار في الأمانات", icon: "committeeRoles", permission: "settings.manage" },
      { href: "/settings/origins", label: "محافظات ومراكز الإقامة", icon: "origins", permission: "settings.manage" },
    ],
  },
  {
    title: "الإدارة",
    items: [
      { href: "/users", label: "المستخدمون", icon: "users", permission: "users.manage" },
      { href: "/audit", label: "سجل العمليات", icon: "audit", permission: "audit.view" },
    ],
  },
];

/** Sections with only the items this user may open; empty sections removed. */
export function navForUser(user: Pick<SessionUser, "role" | "canExport">): NavSection[] {
  return NAV_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => hasPermission(user, i.permission)) })).filter(
    (s) => s.items.length > 0,
  );
}

/** Active when the path is the item itself or below it ("/" only matches exactly). */
export function isNavActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
