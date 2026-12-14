/**
 * Roles, permission matrix and scope rules (SPEC §4). Pure: imported by server checks AND by the UI
 * (to hide what a user can't do). The server is always the real gate — the UI only hides.
 */
import type { Prisma } from "@prisma/client";

export const ROLES = ["SUPER_ADMIN", "ORG_ADMIN", "DATA_ENTRY", "READ_ONLY"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  SUPER_ADMIN: "مدير النظام",
  ORG_ADMIN: "مسؤول التنظيم",
  DATA_ENTRY: "إدخال بيانات",
  READ_ONLY: "قراءة فقط",
};

export const PERMISSIONS = [
  "dashboard.view",
  "member.view",
  "member.viewPhone",
  "member.viewNotes",
  "member.viewIdCard",
  "member.viewIdCardImages",
  "member.viewFee",
  "nationalId.reveal",
  "nationalId.search",
  "member.write",
  "member.setStatus",
  "member.viewChangeLog",
  "activity.view",
  "activity.manage",
  "attendance.manage",
  "correction.create",
  "correction.handle",
  "report.view",
  "import.run",
  "export.run",
  "settings.manage",
  "users.manage",
  "audit.view",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL: readonly Permission[] = PERMISSIONS;

/**
 * SPEC §4 table. "export.run" for ORG_ADMIN is further limited by the user's canExport flag — see canExport().
 * activity.view for every role: the list is visible; attendees are still filtered by scope.
 * member.viewIdCard = national ID card issue/expiry dates (everyone except Read Only).
 * member.viewIdCardImages = view and delete the ID card images (Super Admin / Org Admin). Uploading them is part of
 * member.write, so Data Entry can add or replace an image but never see a stored one.
 * nationalId.search = find a member by the full national ID (audited; limited per hour for users without nationalId.reveal).
 * member.viewFee = membership fee section, to see AND to enter it (Super Admin / Org Admin only).
 */
const MATRIX: Readonly<Record<Role, ReadonlySet<Permission>>> = {
  SUPER_ADMIN: new Set(ALL),
  ORG_ADMIN: new Set<Permission>([
    "dashboard.view",
    "member.view",
    "member.viewPhone",
    "member.viewNotes",
    "member.viewIdCard",
    "member.viewIdCardImages",
    "member.viewFee",
    "nationalId.reveal",
    "nationalId.search",
    "member.write",
    "member.setStatus",
    "member.viewChangeLog",
    "activity.view",
    "activity.manage",
    "attendance.manage",
    "correction.create",
    "correction.handle",
    "report.view",
    "import.run",
    "export.run",
  ]),
  DATA_ENTRY: new Set<Permission>([
    "dashboard.view",
    "member.view",
    "member.viewPhone",
    "member.viewNotes",
    "member.viewIdCard",
    "nationalId.search",
    "member.write",
    "activity.view",
    "attendance.manage",
    "correction.create",
  ]),
  READ_ONLY: new Set<Permission>(["dashboard.view", "member.view", "activity.view"]),
};

/** What the server knows about the logged-in user. Built once per request in src/server/auth.ts. */
export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  canExport: boolean;
  allCenters: boolean;
  /** Assigned centers (ignored when the user sees all centers). */
  centerIds: number[];
  mustChangePassword: boolean;
}

type PermissionSubject = Pick<SessionUser, "role" | "canExport">;
type ScopeSubject = Pick<SessionUser, "role" | "allCenters" | "centerIds">;

export function hasPermission(user: PermissionSubject, permission: Permission): boolean {
  if (permission === "export.run") return canExport(user);
  return MATRIX[user.role].has(permission);
}

/** SPEC §4: Super Admin always; Org Admin only with the canExport flag; nobody else. */
export function canExport(user: PermissionSubject): boolean {
  if (user.role === "SUPER_ADMIN") return true;
  return user.role === "ORG_ADMIN" && user.canExport;
}

/** True when the user is not limited to a list of centers. Super Admin always sees all. */
export function seesAllCenters(user: Pick<SessionUser, "role" | "allCenters">): boolean {
  return user.role === "SUPER_ADMIN" || user.allCenters;
}

/** Centers the user may see, or null for "all centers". An empty array means "none" (deny by default). */
export function scopedCenterIds(user: ScopeSubject): number[] | null {
  return seesAllCenters(user) ? null : [...user.centerIds];
}

/**
 * Prisma filter ANDed into every member query (list, search, browse, reports, export, single record).
 * Scoped users never see أمانة المحافظة members (centerId NULL): `centerId IN (...)` excludes NULL.
 */
export function memberScopeWhere(user: ScopeSubject): Prisma.MemberWhereInput {
  const ids = scopedCenterIds(user);
  if (ids === null) return {};
  if (ids.length === 0) return { id: { in: [] } };
  return { centerId: { in: ids } };
}

/**
 * The opposite of memberScopeWhere: the members this user may NOT see, or null when they see everyone. Written out
 * instead of NOT {...}: `centerId NOT IN (...)` is never true for NULL, so it would leave out أمانة المحافظة members.
 * Used only to COUNT such members (the formation placeholders, SPEC §7B), never to read their data.
 */
export function memberOutOfScopeWhere(user: ScopeSubject): Prisma.MemberWhereInput | null {
  const ids = scopedCenterIds(user);
  if (ids === null) return null;
  if (ids.length === 0) return {};
  return { OR: [{ centerId: null }, { centerId: { notIn: ids } }] };
}

/** Activities in the user's centers plus governorate-wide ones (centerId null) — ARCHITECTURE Q5. */
export function activityScopeWhere(user: ScopeSubject): Prisma.ActivityWhereInput {
  const ids = scopedCenterIds(user);
  if (ids === null) return {};
  if (ids.length === 0) return { id: { in: [] } };
  return { OR: [{ centerId: null }, { centerId: { in: ids } }] };
}

/** Same rule as activityScopeWhere for one activity (null = governorate-wide: visible to every user with a scope). */
export function canSeeActivity(user: ScopeSubject, centerId: number | null): boolean {
  const ids = scopedCenterIds(user);
  return ids === null || (ids.length > 0 && (centerId === null || ids.includes(centerId)));
}

/** centerId null = أمانة المحافظة: only users who see all centers. */
export function isInScope(user: ScopeSubject, centerId: number | null): boolean {
  const ids = scopedCenterIds(user);
  if (ids === null) return true;
  return centerId !== null && ids.includes(centerId);
}
