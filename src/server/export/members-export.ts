import "server-only";
import { decryptNationalId } from "@/lib/crypto";
import { toCsv } from "@/lib/csv";
import { toIsoDate, todayInCairo } from "@/lib/dates";
import { NO_CENTER_LABEL, STATUS_LABELS } from "@/lib/member-labels";
import type { SessionUser } from "@/lib/permissions";
import { filtersToParams, FILTER_PARAMS, type MemberFilters, type MemberSort } from "@/lib/validation/member-filters";
import { logAudit } from "../audit";
import { db } from "../db";
import { buildMemberWhere, findOrdered } from "../members/query";
import { ForbiddenError, UserFacingError } from "../result";

/**
 * Member CSV export (SPEC §12): the caller has already checked canExport. Scope comes from buildMemberWhere.
 * Columns: party code, name, party center, party unit, personal governorate, position, status, join date; phone and
 * national ID only when asked for AND the user is Super Admin (checked here too). ID card images never.
 * Every export is audited (row count, filter keys, extra columns).
 */

export const SENSITIVE_COLUMNS = { phone: "رقم الموبايل", nationalId: "الرقم القومي" } as const;
export type SensitiveColumn = keyof typeof SENSITIVE_COLUMNS;
export const isSensitiveColumn = (v: string): v is SensitiveColumn => Object.hasOwn(SENSITIVE_COLUMNS, v);

export const EXPORT_MAX_ROWS = 50_000;

/** Free-text filter values never reach the audit log: only that they were set (ARCHITECTURE Q6). */
const FREE_TEXT: ReadonlySet<string> = new Set([FILTER_PARAMS.q, FILTER_PARAMS.name, FILTER_PARAMS.partyCode, FILTER_PARAMS.nationalId, FILTER_PARAMS.phone]);
export function auditFilterDetails(f: MemberFilters): string[] {
  return Object.entries(filtersToParams(f)).map(([k, v]) => `${k}=${FREE_TEXT.has(k) ? "[set]" : v}`);
}

function fullNationalId(encrypted: string): string {
  try {
    return decryptNationalId(encrypted);
  } catch {
    throw new UserFacingError("تعذر فك تشفير الرقم القومي. راجع مفاتيح التشفير.");
  }
}

export async function exportMembersCsv(
  user: SessionUser,
  filters: MemberFilters,
  sort: MemberSort,
  source: "browse" | "search",
  extra: readonly SensitiveColumn[] = [],
): Promise<{ csv: string; fileName: string; rows: number }> {
  if (extra.length && user.role !== "SUPER_ADMIN") throw new ForbiddenError("أعمدة الموبايل والرقم القومي لمدير النظام فقط");
  const [withPhone, withId] = [extra.includes("phone"), extra.includes("nationalId")];
  const where = await buildMemberWhere(user, filters);
  const members = await findOrdered(where, filters, sort, { skip: 0, take: EXPORT_MAX_ROWS + 1 }, (args) =>
    db.member.findMany({
      ...args,
      select: {
        id: true, // for ordering only, not exported
        partyCode: true,
        fullName: true,
        status: true,
        joinDate: true,
        center: { select: { name: true } },
        partyUnit: { select: { name: true } },
        originGovernorate: { select: { name: true } },
        position: { select: { name: true } },
        phone: withPhone,
        nationalIdEncrypted: withId,
      },
    }),
  );
  // Never a file that looks complete but isn't.
  if (members.length > EXPORT_MAX_ROWS) throw new UserFacingError(`عدد الأعضاء أكبر من الحد الأقصى للتصدير (${EXPORT_MAX_ROWS.toLocaleString("ar-EG")}). أضف شروطًا للبحث.`);
  const csv = toCsv([
    ["كود الحزب", "الاسم", "المركز الحزبي", "الوحدة الحزبية", "محافظة الإقامة", "المنصب", "الحالة", "تاريخ الانضمام", ...extra.map((c) => SENSITIVE_COLUMNS[c])],
    ...members.map((m) => [
      m.partyCode,
      m.fullName,
      m.center?.name ?? NO_CENTER_LABEL,
      m.partyUnit?.name,
      m.originGovernorate.name,
      m.position.name,
      STATUS_LABELS[m.status],
      toIsoDate(m.joinDate),
      ...extra.map((c) => (c === "phone" ? m.phone : fullNationalId(m.nationalIdEncrypted))),
    ]),
  ]);
  await logAudit({
    actorId: user.id,
    action: "member.export",
    entityType: "Member",
    summary: `تصدير ${members.length} عضو إلى ملف CSV${extra.length ? ` مع: ${extra.map((c) => SENSITIVE_COLUMNS[c]).join("، ")}` : ""}`,
    details: { rows: members.length, source, filters: auditFilterDetails(filters), ...(extra.length ? { columns: [...extra] } : {}) },
  });
  return { csv, fileName: `members-${toIsoDate(todayInCairo())}.csv`, rows: members.length };
}
