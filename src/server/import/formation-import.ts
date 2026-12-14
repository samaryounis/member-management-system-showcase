import "server-only";
import { createHash } from "node:crypto";
import { normalizeArabic } from "@/lib/arabic";
import { hashNationalId } from "@/lib/crypto";
import { formationPlan, formationTitle, outOfScopeText, type FormationLevel, type FormationSlot } from "@/lib/formation";
import {
  checkFormationRows,
  FORMATION_IMPORT_MAX_ROWS,
  FORMATION_SHEET_COLUMNS,
  formationTemplateCsv,
  readFormationSheet,
  type FormationIssue,
  type FormationRowCheck,
} from "@/lib/formation-import";
import { formatNumber } from "@/lib/format";
import { diffMember, named, type MemberSnapshot } from "@/lib/member-history";
import { isInScope, type SessionUser } from "@/lib/permissions";
import { normalizePhone } from "@/lib/phone";
import { SECRETARIAT_GOVERNORATE, secretariatLevelText, secretariatWithRole } from "@/lib/secretariat";
import { IMPORT_MAX_BYTES } from "@/lib/validation/member-import";
import { logAudit } from "../audit";
import { readCsvUpload } from "../csv-upload";
import { db } from "../db";
import { UserFacingError } from "../result";

/**
 * Formation sheet import (SPEC §12A), mode A: assign the sheet's slots to members who are already registered, matched by
 * national ID in the importer's scope. It only sets secretariat, level and role: name, phone and the rest are never written.
 * Preview → confirm as the members import (§12): nothing is kept between the two steps, confirm reads the file again and
 * `token` makes it save exactly what the preview showed. Mode D: the «غير مسجل» rows as the standard members import file.
 * The caller has checked "import.run".
 */

const CHANGED = "تغيرت البيانات بعد المعاينة (في الملف أو في النظام). لم يُحفظ شيء. اضغط «معاينة» مرة أخرى.";
const NOT_REGISTERED = "غير مسجل: لا يوجد عضو بهذا الرقم القومي. يمكنك تنزيله في «ملف استكمال غير المسجلين».";
const SAMPLE_ROWS = 100;
const COLUMN = Object.fromEntries(FORMATION_SHEET_COLUMNS.map((c) => [c.key, c.label])) as Record<(typeof FORMATION_SHEET_COLUMNS)[number]["key"], string>;

export interface FormationImportPreview {
  title: string;
  /** rows under the header */
  total: number;
  /** slots with nobody: nothing to save */
  vacant: number;
  /** valid rows that change a member's secretariat */
  assign: number;
  /** valid rows already so in the member file */
  unchanged: number;
  errorRows: number;
  errors: FormationIssue[];
  /** «غير مسجل» rows without another error: what D gives */
  unregistered: number;
  warningRows: number;
  warnings: FormationIssue[];
  /** the valid rows: the registered name, never phone or national ID */
  sample: { row: number; slot: string; fullName: string; current: string | null; change: boolean }[];
  token: string;
}

interface Matched {
  row: number;
  slot: FormationSlot;
  member: {
    id: string;
    fullName: string;
    committeeId: number | null;
    committeeCenterId: number | null;
    committeeRoleId: number | null;
    updatedAt: Date;
  };
  change: boolean;
}

type Lists = Awaited<ReturnType<typeof loadLists>>;
async function loadLists() {
  const order = [{ sortOrder: "asc" as const }, { id: "asc" as const }];
  const [centers, committees, roles] = await Promise.all([
    db.center.findMany({ orderBy: order, select: { id: true, name: true } }),
    db.committee.findMany({ orderBy: order, select: { id: true, name: true, centerLevelName: true } }),
    db.committeeRole.findMany({ orderBy: order, select: { id: true, name: true } }),
  ]);
  return { centers, committees, roles };
}

const levelCenterId = (level: FormationLevel) => (level.kind === "center" ? level.centerId : null);

/** Secretariat, level and role as the change log keeps them (same as a member edit, SPEC §6A). */
function slotSnapshot(lists: Lists, committeeId: number | null, centerId: number | null, roleId: number | null): MemberSnapshot {
  const name = (list: { id: number; name: string }[], id: number | null) => (id === null ? null : list.find((x) => x.id === id)?.name);
  return {
    committeeId: named(committeeId, name(lists.committees, committeeId)),
    committeeLevel:
      committeeId === null
        ? { key: null, text: null }
        : centerId === null
          ? { key: SECRETARIAT_GOVERNORATE, text: secretariatLevelText(null) }
          : named(centerId, name(lists.centers, centerId)),
    committeeRoleId: named(roleId, name(lists.roles, roleId)),
  };
}

async function analyze(actor: SessionUser, file: unknown) {
  const rows = await readCsvUpload(file, IMPORT_MAX_BYTES);
  const lists = await loadLists();
  const sheet = readFormationSheet(rows, lists.centers);
  if (!sheet.ok) throw new UserFacingError(sheet.error);
  if (sheet.rows.length === 0) throw new UserFacingError("لا توجد صفوف تحت صف الأعمدة");
  if (sheet.rows.length > FORMATION_IMPORT_MAX_ROWS) throw new UserFacingError(`الحد الأقصى ${formatNumber(FORMATION_IMPORT_MAX_ROWS)} صف في ملف التشكيل`);
  const level = sheet.level;
  const plan = formationPlan(level, lists.committees, lists.roles);
  if (plan.missing.length) {
    throw new UserFacingError(`لا يمكن قراءة التشكيل: لم يُعثر في القوائم على ${plan.missing.map((n) => `«${n}»`).join("، ")}. راجع الإعدادات.`);
  }
  const { vacant, checked } = checkFormationRows(sheet.rows, plan);

  // The registered members, by national ID (without scope, like the members import: out of scope is an error, not «غير مسجل»).
  const hashes = [...new Set(checked.flatMap((c) => (c.nationalId ? [hashNationalId(c.nationalId)] : [])))];
  const found = await db.member.findMany({
    where: { nationalIdHash: { in: hashes } },
    select: {
      id: true,
      fullName: true,
      nameNormalized: true,
      phone: true,
      centerId: true,
      committeeId: true,
      committeeCenterId: true,
      committeeRoleId: true,
      updatedAt: true,
      nationalIdHash: true,
    },
  });
  const byHash = new Map(found.map((m) => [m.nationalIdHash, m]));
  const centerAt = levelCenterId(level);
  const unregistered: FormationRowCheck[] = [];
  const matched: (Matched & { check: FormationRowCheck; registered: (typeof found)[number] })[] = [];
  for (const c of checked) {
    const m = c.nationalId ? byHash.get(hashNationalId(c.nationalId)) : undefined;
    if (c.nationalId && !m) {
      if (c.issues.length === 0) unregistered.push(c);
      c.issues.push({ row: c.sheet.row, column: COLUMN.nationalId, message: NOT_REGISTERED });
    } else if (m && !isInScope(actor, m.centerId)) {
      c.issues.push({ row: c.sheet.row, column: COLUMN.nationalId, message: "العضو خارج نطاق صلاحيتك" });
    }
    if (c.issues.length || !m || !c.slot) continue;
    const change = m.committeeId !== c.slot.committeeId || m.committeeCenterId !== centerAt || m.committeeRoleId !== c.slot.roleId;
    matched.push({ row: c.sheet.row, slot: c.slot, member: m, change, check: c, registered: m });
  }

  // Warnings, to accept before confirming. Name and phone are never written; a member in another secretariat moves.
  const warnings: FormationIssue[] = [];
  const warn = (row: number, column: string, message: string) => warnings.push({ row, column, message });
  const centerName = (id: number | null) => (id === null ? null : (lists.centers.find((c) => c.id === id)?.name ?? ""));
  const currentText = (m: Matched["member"]) => {
    const c = lists.committees.find((x) => x.id === m.committeeId);
    if (!c) return null;
    return secretariatWithRole(c, centerName(m.committeeCenterId), lists.roles.find((r) => r.id === m.committeeRoleId)?.name ?? null);
  };
  // A one-person slot already held at this level by someone this file does not move: both will show, with the badge (§7B).
  const singles = matched.filter((x) => x.change && x.slot.single);
  const holders = singles.length
    ? await db.member.findMany({
        where: {
          committeeCenterId: centerAt,
          OR: singles.map((x) => ({ committeeId: x.slot.committeeId, committeeRoleId: x.slot.roleId })),
          id: { notIn: matched.map((x) => x.member.id) },
        },
        orderBy: [{ nameNormalized: "asc" }, { id: "asc" }],
        select: { fullName: true, centerId: true, committeeId: true, committeeRoleId: true },
      })
    : [];
  for (const x of matched) {
    const r = x.registered;
    const sheetRow = x.check.sheet;
    if (sheetRow.fullName && normalizeArabic(sheetRow.fullName) !== r.nameNormalized) {
      warn(x.row, COLUMN.fullName, `يختلف عن الاسم المسجل «${r.fullName}». لن يُغيَّر الاسم.`);
    }
    if (sheetRow.phone && normalizePhone(sheetRow.phone) !== r.phone) warn(x.row, COLUMN.phone, "يختلف عن التلفون المسجل. لن يُغيَّر التلفون.");
    const current = currentText(x.member);
    if (x.change && current) warn(x.row, COLUMN.slot, `مسجل حاليًا في ${current}، وسيُنقل إلى «${x.slot.label}».`);
    if (x.change && x.slot.single) {
      const now = holders.filter((h) => h.committeeId === x.slot.committeeId && h.committeeRoleId === x.slot.roleId);
      if (now.length) {
        const who = now.map((h) => (isInScope(actor, h.centerId) ? `«${h.fullName}»` : outOfScopeText(centerName(h.centerId)))).join("، ");
        warn(
          x.row,
          COLUMN.slot,
          `«${x.slot.label}» يشغله الآن: ${who}. لن يُغيَّر؛ سيظهر الاثنان في التشكيل مع تنبيه، وتصحح ذلك يدويًا من ملف العضو.`,
        );
      }
    }
  }
  warnings.sort((a, b) => a.row - b.row);

  const errors = checked.flatMap((c) => c.issues);
  const preview: FormationImportPreview = {
    title: formationTitle(level),
    total: sheet.rows.length,
    vacant: vacant.length,
    assign: matched.filter((x) => x.change).length,
    unchanged: matched.filter((x) => !x.change).length,
    errorRows: checked.filter((c) => c.issues.length).length,
    errors,
    unregistered: unregistered.length,
    warningRows: new Set(warnings.map((w) => w.row)).size,
    warnings,
    sample: matched.slice(0, SAMPLE_ROWS).map((x) => ({
      row: x.row,
      slot: x.slot.label,
      fullName: x.member.fullName,
      current: currentText(x.member),
      change: x.change,
    })),
    token: createHash("sha256")
      .update(
        JSON.stringify([
          actor.id,
          levelCenterId(level),
          sheet.rows.length,
          matched.map((x) => [x.row, x.member.id, x.slot.key, x.change, x.member.updatedAt.toISOString()]),
          warnings,
        ]),
      )
      .digest("hex"),
  };
  return { level, lists, matched, unregistered, preview };
}

export async function previewFormationImport(actor: SessionUser, file: unknown): Promise<FormationImportPreview> {
  return (await analyze(actor, file)).preview;
}

/**
 * A: set secretariat, level and role of every valid row that changes something, all in one transaction or none; change log
 * per member (as an edit), ONE audit row with counts. The current holder of a one-person slot is never touched.
 */
export async function importFormation(
  actor: SessionUser,
  file: unknown,
  confirm: { token: string; warningsAccepted: boolean },
): Promise<{ assigned: number; unchanged: number; errors: number }> {
  const { level, lists, matched, preview } = await analyze(actor, file);
  if (preview.token !== confirm.token) throw new UserFacingError(CHANGED);
  const changes = matched.filter((x) => x.change);
  if (changes.length === 0) throw new UserFacingError("لا يوجد أعضاء لتعيينهم: كل الصفوف الصالحة مسجلة بالفعل في مواقعها");
  if (preview.warningRows && !confirm.warningsAccepted) throw new UserFacingError("راجع التنبيهات ثم ضع علامة الموافقة عليها قبل التأكيد");

  const centerAt = levelCenterId(level);
  await db.$transaction(
    async (tx) => {
      for (const x of changes) {
        const m = x.member;
        const { count } = await tx.member.updateMany({
          where: { id: m.id, updatedAt: m.updatedAt }, // somebody saved this member after the preview
          data: { committeeId: x.slot.committeeId, committeeCenterId: centerAt, committeeRoleId: x.slot.roleId, updatedById: actor.id },
        });
        if (count === 0) throw new UserFacingError(CHANGED);
        const entries = diffMember(
          slotSnapshot(lists, m.committeeId, m.committeeCenterId, m.committeeRoleId),
          slotSnapshot(lists, x.slot.committeeId, centerAt, x.slot.roleId),
        );
        await tx.memberChangeLog.createMany({ data: entries.map((e) => ({ ...e, memberId: m.id, changedById: actor.id })) });
      }
      await logAudit(
        {
          actorId: actor.id,
          action: "formation.import",
          entityType: "Formation",
          entityId: centerAt === null ? "governorate" : String(centerAt),
          summary: `استيراد ${formationTitle(level)}: تعيين ${changes.length} عضو`,
          details: {
            level: level.kind === "center" ? level.centerName : secretariatLevelText(null),
            assigned: changes.length,
            unchanged: preview.unchanged,
            errors: preview.errorRows,
          },
        },
        tx,
      );
    },
    { maxWait: 10_000, timeout: 60_000 },
  );
  return { assigned: changes.length, unchanged: preview.unchanged, errors: preview.errorRows };
}

/**
 * D: the «غير مسجل» rows without another error, as the standard members import file with what the sheet gives (name,
 * national ID, phone, address, job title, secretariat, level, role). Only the importer's own file goes back: no member data.
 */
export async function formationUnregisteredCsv(actor: SessionUser, file: unknown): Promise<{ csv: string; count: number }> {
  const { level, lists, unregistered } = await analyze(actor, file);
  if (unregistered.length === 0) throw new UserFacingError("لا توجد صفوف «غير مسجل» بلا أخطاء أخرى في هذا الملف");
  const levelText = level.kind === "center" ? level.centerName : secretariatLevelText(null);
  const csv = formationTemplateCsv(
    unregistered.map((c) => ({
      sheet: c.sheet,
      nationalId: c.nationalId!,
      committee: lists.committees.find((x) => x.id === c.slot!.committeeId)!.name,
      level: levelText,
      role: lists.roles.find((r) => r.id === c.slot!.roleId)!.name,
    })),
  );
  return { csv, count: unregistered.length };
}
