import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "./db";

/**
 * Audit log (SPEC §13). Rule: summary and details NEVER contain personal data —
 * no names, phones, national IDs, addresses, notes or free-text search terms.
 * Allowed: ids, party codes, counts, enum values, changed FIELD NAMES. Not the name of an uploaded file: it could hold a person's name.
 */
export const AUDIT_ACTIONS = [
  "auth.login",
  "auth.login.failed",
  "auth.login.locked",
  "auth.logout",
  "auth.password.change",
  "system.seed",
  "system.setup",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number] | `${string}.${string}`;

type DetailValue = string | number | boolean | null | readonly string[] | readonly number[];

export interface AuditEntry {
  actorId: string | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  /** Short Arabic sentence, no personal data. */
  summary: string;
  details?: Readonly<Record<string, DetailValue>>;
}

type Client = Pick<Prisma.TransactionClient, "auditLog">;

/** Write one audit row. Pass `tx` to write inside the same transaction as the change. */
export async function logAudit(entry: AuditEntry, tx: Client = db): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary.slice(0, 300),
      details: (entry.details ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}
