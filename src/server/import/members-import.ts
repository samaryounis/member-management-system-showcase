import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { normalizeArabic, toLatinDigits } from "@/lib/arabic";
import { encryptNationalId, hashNationalId, nationalIdLast4 } from "@/lib/crypto";
import { PARTY_CODE_PATTERN } from "@/lib/constants";
import { toIsoDate, todayInCairo } from "@/lib/dates";
import { formatNumber } from "@/lib/format";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import { normalizeNationalId } from "@/lib/national-id";
import { hasPermission, isInScope, seesAllCenters, type SessionUser } from "@/lib/permissions";
import { parseMemberForm, type MemberData } from "@/lib/validation/member";
import { buildImportIndexes, IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, importColumnLabel, importRowToInput, readImportHeader } from "@/lib/validation/member-import";
import { logAudit } from "../audit";
import { readCsvUpload } from "../csv-upload";
import { db } from "../db";
import { formColumns } from "../members/service";
import { UserFacingError } from "../result";

/**
 * Members CSV import (SPEC §12): preview → confirm. Nothing is kept on the server between the two steps: confirm sends the
 * same file again and it is validated again (ARCHITECTURE Q2). `token` is a fingerprint of everything that would be saved, so
 * confirm saves exactly what the preview showed, or refuses. The caller has checked "import.run".
 */

const PREVIEW_ROWS = 20;
const INSERT_BATCH = 400;
const CHANGED = "تغيرت البيانات بعد المعاينة (في الملف أو في النظام). لم يُحفظ أي عضو. اضغط «معاينة» مرة أخرى.";

export interface ImportIssue {
  row: number;
  /** Arabic column name; "" = the whole row */
  column: string;
  message: string;
}
export interface ImportPreview {
  total: number;
  valid: number;
  errorRows: number;
  errors: ImportIssue[];
  warningRows: number;
  warnings: ImportIssue[];
  /** valid rows without consent */
  noConsent: number;
  perCenter: { center: string; count: number }[];
  /** first valid rows; no phone and no national ID */
  sample: { row: number; partyCode: string | null; fullName: string; center: string; unit: string | null; position: string; joinDate: string }[];
  token: string;
}

interface ValidRow {
  row: number;
  data: MemberData;
}

const inFile = (rows: number[]) => `مكرر في الملف (الصفوف ${rows.slice(0, 5).map(formatNumber).join("، ")}${rows.length > 5 ? "…" : ""})`;
const nameKey = (centerId: number | null, name: string) => `${centerId ?? ""}|${normalizeArabic(name)}`;

/** key → row numbers; rows without a key are left out. */
function groupRows<T extends { row: number }>(items: readonly T[], key: (t: T) => string | null): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const t of items) {
    const k = key(t);
    if (!k) continue;
    const rows = out.get(k);
    if (rows) rows.push(t.row);
    else out.set(k, [t.row]);
  }
  return out;
}

async function loadLists() {
  const named = { select: { id: true, name: true } } as const;
  const [centers, units, positions, committees, committeeRoles, governorates, districts] = await Promise.all([
    db.center.findMany(named),
    db.village.findMany({ select: { id: true, name: true, centerId: true } }),
    db.partyPosition.findMany(named),
    db.committee.findMany({ select: { id: true, name: true, centerLevelName: true } }),
    db.committeeRole.findMany(named),
    db.originGovernorate.findMany(named),
    db.originDistrict.findMany({ select: { id: true, name: true, governorateId: true, type: true } }),
  ]);
  return { centers, units, positions, committees, committeeRoles, governorates, districts };
}

async function analyze(actor: SessionUser, file: unknown): Promise<{ valid: ValidRow[]; preview: ImportPreview }> {
  const header = readImportHeader(await readCsvUpload(file, IMPORT_MAX_BYTES));
  if (!header.ok) throw new UserFacingError(header.error);
  const { columns, rows } = header;
  if (rows.length === 0) throw new UserFacingError("الملف لا يحتوي على صفوف أعضاء");
  if (rows.length > IMPORT_MAX_ROWS) throw new UserFacingError(`الحد الأقصى ${formatNumber(IMPORT_MAX_ROWS)} صف في الملف`);

  const lists = await loadLists();
  const idx = buildImportIndexes(lists);

  // 1. Each row alone: the rules of the member form, and the user's scope
  const today = todayInCairo();
  const opts = { canFee: hasPermission(actor, "member.viewFee"), requireCenter: !seesAllCenters(actor), consentOptional: true };
  const parsed = rows.map(({ row, cells }) => {
    const r = importRowToInput(cells, columns, idx);
    const result = parseMemberForm(r.input, "create", today, opts);
    const found = { ...(result.ok ? {} : result.errors), ...r.errors };
    const centerId = r.input.centerId ? Number(r.input.centerId) : null;
    if (centerId !== null && !isInScope(actor, centerId)) found.centerId = "لا يمكنك إضافة أعضاء في هذا المركز";
    const issues: ImportIssue[] = Object.entries(found)
      .filter(([f]) => !r.silent.has(f))
      .map(([f, message]) => ({ row, column: f === "form" ? "" : importColumnLabel(f), message }));
    const nid = normalizeNationalId(r.input.nationalId ?? "");
    const code = toLatinDigits(r.input.partyCode ?? "").replace(/\s/g, "");
    return {
      row,
      issues,
      data: result.ok ? result.data : null,
      warnings: r.warnings.map((w): ImportIssue => ({ row, column: importColumnLabel(w.field), message: w.message })),
      hash: /^\d{14}$/.test(nid) ? hashNationalId(nid) : null,
      code: PARTY_CODE_PATTERN.test(code) ? code : null,
    };
  });

  // 2. Duplicates. Inside the file EVERY copy is an error (a person must decide which one is right); then the database,
  // without scope, like the form.
  const hashes = groupRows(parsed, (p) => p.hash);
  const codes = groupRows(parsed, (p) => p.code);
  const [savedIds, savedCodes] = await Promise.all([
    db.member.findMany({ where: { nationalIdHash: { in: [...hashes.keys()] } }, select: { nationalIdHash: true, centerId: true } }),
    db.member.findMany({ where: { partyCode: { in: [...codes.keys()] } }, select: { partyCode: true, centerId: true } }),
  ]);
  const owner = (centerId: number | null) => (isInScope(actor, centerId) ? "لعضو آخر" : "(خارج نطاقك)");
  const idOwner = new Map(savedIds.map((m) => [m.nationalIdHash, owner(m.centerId)]));
  const codeOwner = new Map(savedCodes.map((m) => [m.partyCode!, owner(m.centerId)]));
  for (const p of parsed) {
    const add = (field: string, message: string) => p.issues.push({ row: p.row, column: importColumnLabel(field), message });
    if (p.hash && hashes.get(p.hash)!.length > 1) add("nationalId", inFile(hashes.get(p.hash)!));
    if (p.code && codes.get(p.code)!.length > 1) add("partyCode", inFile(codes.get(p.code)!));
    if (p.hash && idOwner.has(p.hash)) add("nationalId", `هذا الرقم القومي مسجل بالفعل ${idOwner.get(p.hash)}`);
    if (p.code && codeOwner.has(p.code)) add("partyCode", `كود الحزب مستخدم بالفعل ${codeOwner.get(p.code)}`);
  }

  // 3. The valid rows. Same name in the same center is a warning to accept, as in the form (SPEC §5.2).
  const good = parsed.flatMap((p) => (p.issues.length === 0 && p.data ? [{ row: p.row, data: p.data, warnings: p.warnings }] : []));
  const names = groupRows(good, (p) => nameKey(p.data.centerId, p.data.fullName));
  const sameName = await db.member.findMany({
    where: { nameNormalized: { in: [...new Set(good.map((p) => normalizeArabic(p.data.fullName)))] } },
    select: { nameNormalized: true, centerId: true },
  });
  const savedNames = new Set(sameName.map((m) => `${m.centerId ?? ""}|${m.nameNormalized}`));
  for (const p of good) {
    const key = nameKey(p.data.centerId, p.data.fullName);
    const warn = (message: string) => p.warnings.push({ row: p.row, column: importColumnLabel("fullName"), message });
    if (savedNames.has(key)) warn("يوجد عضو مسجل بنفس الاسم في نفس المركز");
    if (names.get(key)!.length > 1) warn(`نفس الاسم في نفس المركز ${inFile(names.get(key)!)}`);
  }

  const valid = good.map(({ row, data }) => ({ row, data }));
  const warnings = good.flatMap((p) => p.warnings);
  const nameOf = (l: { id: number; name: string }[]) => new Map(l.map((x) => [x.id, x.name]));
  const [centerName, unitName, positionName] = [nameOf(lists.centers), nameOf(lists.units), nameOf(lists.positions)];
  const centerLabel = (id: number | null) => (id === null ? NO_CENTER_LABEL : centerName.get(id)!);
  const perCenter = new Map<string, number>();
  for (const v of valid) perCenter.set(centerLabel(v.data.centerId), (perCenter.get(centerLabel(v.data.centerId)) ?? 0) + 1);
  return {
    valid,
    preview: {
      total: rows.length,
      valid: valid.length,
      errorRows: rows.length - valid.length,
      errors: parsed.flatMap((p) => p.issues),
      warningRows: new Set(warnings.map((w) => w.row)).size,
      warnings,
      noConsent: valid.filter((v) => !v.data.consentDate).length,
      perCenter: [...perCenter].map(([center, count]) => ({ center, count })).sort((a, b) => b.count - a.count),
      sample: valid.slice(0, PREVIEW_ROWS).map(({ row, data }) => ({
        row,
        partyCode: data.partyCode,
        fullName: data.fullName,
        center: centerLabel(data.centerId),
        unit: data.partyUnitId ? unitName.get(data.partyUnitId)! : null,
        position: positionName.get(data.positionId)!,
        joinDate: toIsoDate(data.joinDate),
      })),
      token: createHash("sha256").update(JSON.stringify([actor.id, rows.length, valid, warnings])).digest("hex"),
    },
  };
}

export async function previewMemberImport(actor: SessionUser, file: unknown): Promise<ImportPreview> {
  return (await analyze(actor, file)).preview;
}

/** Save the valid rows: all of them in one transaction, or none. */
export async function importMembers(
  actor: SessionUser,
  file: unknown,
  confirm: { token: string; warningsAccepted: boolean },
): Promise<{ created: number; errors: number }> {
  const { valid, preview } = await analyze(actor, file);
  if (preview.token !== confirm.token) throw new UserFacingError(CHANGED);
  if (valid.length === 0) throw new UserFacingError("لا توجد صفوف صالحة للإضافة");
  if (preview.warningRows && !confirm.warningsAccepted) throw new UserFacingError("راجع التنبيهات ثم ضع علامة الموافقة عليها قبل الإضافة");

  const members = valid.map(({ data: d }) => ({
    ...formColumns(d),
    id: randomUUID(), // made here, so the syndicates can point to it; as hard to guess as a cuid
    nationalIdEncrypted: encryptNationalId(d.nationalId!),
    nationalIdHash: hashNationalId(d.nationalId!),
    nationalIdLast4: nationalIdLast4(d.nationalId!),
    birthDate: d.birthDate!,
    gender: d.gender!,
    status: "ACTIVE" as const,
    consentDate: d.consentDate,
    consentMethod: d.consentMethod,
    consentRecordedById: d.consentDate ? actor.id : null,
    createdById: actor.id,
    updatedById: actor.id,
  }));
  const syndicates = valid.flatMap(({ data }, i) => data.syndicates.map((s) => ({ ...s, memberId: members[i]!.id })));
  try {
    await db.$transaction(
      async (tx) => {
        for (let i = 0; i < members.length; i += INSERT_BATCH) await tx.member.createMany({ data: members.slice(i, i + INSERT_BATCH) });
        if (syndicates.length) await tx.memberSyndicate.createMany({ data: syndicates });
        await logAudit(
          {
            actorId: actor.id,
            action: "member.import",
            entityType: "Member",
            summary: `إضافة ${members.length} عضو من ملف CSV`,
            details: { created: members.length, errors: preview.errorRows },
          },
          tx,
        );
      },
      { maxWait: 10_000, timeout: 120_000 },
    );
  } catch (e) {
    // Somebody saved the same national ID / code, or deleted a list entry, after the check above.
    if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2002" || e.code === "P2003")) throw new UserFacingError(CHANGED);
    throw e;
  }
  return { created: members.length, errors: preview.errorRows };
}
