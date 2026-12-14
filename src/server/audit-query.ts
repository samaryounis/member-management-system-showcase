import "server-only";
import type { Prisma } from "@prisma/client";
import { addDaysUtc, parseIsoDate, startOfCairoDay } from "@/lib/dates";
import { clampPage } from "@/lib/url-values";
import { db } from "./db";

export interface AuditFilters {
  action?: string;
  userId?: string;
  /** "YYYY-MM-DD", Cairo calendar days, inclusive */
  from?: string;
  to?: string;
}

export const AUDIT_PAGE_SIZE = 50;

export function auditWhere(f: AuditFilters): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = {};
  if (f.action) where.action = f.action;
  if (f.userId === "none") where.actorId = null;
  else if (f.userId) where.actorId = f.userId;
  const from = parseIsoDate(f.from);
  const to = parseIsoDate(f.to);
  if (from || to) {
    where.createdAt = {
      ...(from ? { gte: startOfCairoDay(from) } : {}),
      ...(to ? { lt: startOfCairoDay(addDaysUtc(to, 1)) } : {}),
    };
  }
  return where;
}

export async function listAudit(f: AuditFilters, requestedPage: number) {
  const where = auditWhere(f);
  const total = await db.auditLog.count({ where });
  const page = clampPage(requestedPage, total, AUDIT_PAGE_SIZE);
  const rows = await db.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * AUDIT_PAGE_SIZE,
    take: AUDIT_PAGE_SIZE,
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      summary: true,
      details: true,
      createdAt: true,
      actor: { select: { fullName: true, username: true } },
    },
  });
  return { total, rows, page };
}

/** Options for the filter selects. */
export async function auditFilterOptions() {
  const [actions, users] = await Promise.all([
    db.auditLog.groupBy({ by: ["action"], orderBy: { action: "asc" } }),
    db.user.findMany({ orderBy: { fullName: "asc" }, select: { id: true, fullName: true, username: true } }),
  ]);
  return { actions: actions.map((a) => a.action), users };
}
