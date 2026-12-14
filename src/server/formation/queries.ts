import "server-only";
import type { Prisma } from "@prisma/client";
import { decryptNationalId } from "@/lib/crypto";
import {
  formationColumns,
  formationPlan,
  formationSlotPairs,
  formationTitle,
  outOfScopeText,
  type FormationColumns,
  type FormationLevel,
  type FormationPlan,
  type FormationSlot,
} from "@/lib/formation";
import { maskFromParts } from "@/lib/national-id";
import { isInScope, memberOutOfScopeWhere, memberScopeWhere, seesAllCenters, type SessionUser } from "@/lib/permissions";
import { SECRETARIAT_GOVERNORATE_LABEL } from "@/lib/secretariat";
import { logAudit } from "../audit";
import { db } from "../db";
import { ForbiddenError, UserFacingError } from "../result";

/**
 * Secretariat formation (SPEC §7B): the leadership slots of one level (formationPlan, src/lib/formation.ts). Members are
 * picked by their secretariat LEVEL (committeeCenterId), whatever their own party center, so a center's formation can hold
 * members of other centers. Those outside the viewer's scope are only COUNTED, grouped by slot and own center: their name,
 * phone or national ID never leave the database. The three short lists first (they give the slots), then one member query
 * (plus that count for scoped users, in parallel); no query per secretariat.
 * The print view may ask for the full national IDs (users with nationalId.reveal): decrypted for the members in scope
 * only, with ONE audit row for the whole print (level and number of members, never the numbers).
 */

export interface FormationMemberRow {
  kind: "member";
  id: string;
  fullName: string;
  jobTitle: string | null;
  /** masked, or full when the print asked for it (Formation.fullNationalIds); null without the column (Read Only) */
  nationalId: string | null;
  /** null when the viewer may not see phones */
  phone: string | null;
  address: string | null;
  active: boolean;
}
/** A member the viewer may not see: the slot still counts, nothing else is shown. */
export interface FormationPlaceholderRow {
  kind: "outOfScope";
  text: string;
}
export type FormationRow = FormationMemberRow | FormationPlaceholderRow;

export interface FormationSlotRows extends FormationSlot {
  /** members by name, then placeholders; empty = «لم يُحدد» */
  rows: FormationRow[];
  /** a slot for one person that has two or more */
  duplicate: boolean;
}
export interface FormationSecretariat {
  id: number;
  /** the name at this level («أمانة المركز» on a center page) */
  name: string;
  slots: FormationSlotRows[];
  count: number;
}
export interface Formation {
  level: FormationLevel;
  title: string;
  columns: FormationColumns;
  /** the national IDs are the full numbers (print view, audited) */
  fullNationalIds: boolean;
  /** secretariats with at least one slot, in the list order */
  secretariats: FormationSecretariat[];
  /** people in the formation, placeholders included */
  total: number;
  outOfScope: number;
  slotCount: number;
  filledSlots: number;
  duplicateSlots: number;
  /** list names the formation needs but could not find (renamed in the settings) */
  missingNames: string[];
}

const memberSelect = {
  id: true,
  fullName: true,
  jobTitle: true,
  birthDate: true,
  nationalIdLast4: true,
  phone: true,
  address: true,
  status: true,
  committeeId: true,
  committeeRoleId: true,
} satisfies Prisma.MemberSelect;

/** Members in a leadership slot at this level (committeeCenterId NULL = «المحافظة»); none when the plan has no slot. */
function slotsWhere(level: FormationLevel, plan: FormationPlan): Prisma.MemberWhereInput {
  const pairs = formationSlotPairs(plan);
  return {
    committeeCenterId: level.kind === "center" ? level.centerId : null,
    OR: pairs.length ? pairs.map((p) => ({ committeeRoleId: p.roleId, committeeId: { in: p.committeeIds } })) : [{ id: { in: [] } }],
  };
}

/**
 * The formation of a center in the user's scope, or of the governorate (users who see all centers only). Rows of a slot:
 * the members the user may see, by name, then one placeholder per member they may not, by center order.
 * `fullNationalIds` (print view) is ignored without nationalId.reveal.
 */
export async function getFormation(user: SessionUser, level: FormationLevel, opts: { fullNationalIds?: boolean } = {}): Promise<Formation> {
  const allowed = level.kind === "governorate" ? seesAllCenters(user) : isInScope(user, level.centerId);
  if (!allowed) throw new ForbiddenError("ليس لديك صلاحية على هذا التشكيل");

  const outside = memberOutOfScopeWhere(user);
  const columns = formationColumns(user);
  const full = !!opts.fullNationalIds && columns.reveal;
  const [committees, roles, centers] = await Promise.all([
    db.committee.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true, centerLevelName: true } }),
    db.committeeRole.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true } }),
    outside ? db.center.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true } }) : [],
  ]);
  const plan = formationPlan(level, committees, roles);
  const at = slotsWhere(level, plan);
  const [members, hidden] = await Promise.all([
    db.member.findMany({
      where: { AND: [at, memberScopeWhere(user)] },
      orderBy: [{ nameNormalized: "asc" }, { id: "asc" }],
      select: { ...memberSelect, nationalIdEncrypted: full },
    }),
    outside
      ? db.member.groupBy({ by: ["committeeId", "committeeRoleId", "centerId"], where: { AND: [at, outside] }, _count: { _all: true } })
      : [],
  ]);

  const decrypt = (payload: string) => {
    try {
      return decryptNationalId(payload);
    } catch {
      throw new UserFacingError("تعذر فك تشفير الرقم القومي. راجع مفاتيح التشفير.");
    }
  };
  const rowsBySlot = new Map<string, FormationRow[]>();
  const push = (committeeId: number | null, roleId: number | null, row: FormationRow) => {
    const key = `${committeeId}:${roleId}`;
    const list = rowsBySlot.get(key);
    if (list) list.push(row);
    else rowsBySlot.set(key, [row]);
  };
  for (const m of members) {
    push(m.committeeId, m.committeeRoleId, {
      kind: "member",
      id: m.id,
      fullName: m.fullName,
      jobTitle: m.jobTitle,
      nationalId: full ? decrypt(m.nationalIdEncrypted) : columns.nationalId ? maskFromParts(m.birthDate, m.nationalIdLast4) : null,
      phone: columns.phone ? m.phone : null,
      address: m.address,
      active: m.status === "ACTIVE",
    });
  }
  // Placeholders after the named rows, أمانة المحافظة first, then centers in their list order.
  const order = new Map(centers.map((c, i) => [c.id, i]));
  const names = new Map(centers.map((c) => [c.id, c.name]));
  const rank = (centerId: number | null) => (centerId === null ? -1 : (order.get(centerId) ?? centers.length));
  for (const h of [...hidden].sort((a, b) => rank(a.centerId) - rank(b.centerId))) {
    const text = outOfScopeText(h.centerId === null ? null : (names.get(h.centerId) ?? ""));
    for (let i = 0; i < h._count._all; i++) push(h.committeeId, h.committeeRoleId, { kind: "outOfScope", text });
  }

  const secretariats = plan.secretariats
    .filter((s) => s.slots.length > 0)
    .map((s): FormationSecretariat => {
      const slots = s.slots.map((slot) => {
        const rows = rowsBySlot.get(slot.key) ?? [];
        return { ...slot, rows, duplicate: slot.single && rows.length > 1 };
      });
      return { id: s.id, name: s.name, slots, count: slots.reduce((n, x) => n + x.rows.length, 0) };
    });
  const allSlots = secretariats.flatMap((s) => s.slots);

  const title = formationTitle(level);
  if (full) {
    await logAudit({
      actorId: user.id,
      action: "formation.printFullId",
      entityType: "Formation",
      entityId: level.kind === "center" ? String(level.centerId) : "governorate",
      summary: `طباعة ${title} بالأرقام القومية كاملة (${members.length} عضو)`,
      details: { level: level.kind === "center" ? level.centerName : SECRETARIAT_GOVERNORATE_LABEL, count: members.length },
    });
  }

  return {
    level,
    title,
    columns,
    fullNationalIds: full,
    secretariats,
    total: allSlots.reduce((n, s) => n + s.rows.length, 0),
    outOfScope: hidden.reduce((n, h) => n + h._count._all, 0),
    slotCount: allSlots.length,
    filledSlots: allSlots.filter((s) => s.rows.length > 0).length,
    duplicateSlots: allSlots.filter((s) => s.duplicate).length,
    missingNames: plan.missing,
  };
}
