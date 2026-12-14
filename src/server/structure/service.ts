import "server-only";
import { normalizeArabic } from "@/lib/arabic";
import { ORIGIN_DISTRICT_TYPE_LABELS, sortOriginDistricts, type OriginDistrictType } from "@/lib/member-labels";
import type { SessionUser } from "@/lib/permissions";
import { hasParent, isReorderable, STRUCTURE_LABELS, type StructureKind } from "@/lib/validation/structure";
import { logAudit } from "../audit";
import { db } from "../db";
import { UserFacingError } from "../result";

/**
 * Settings lists (SPEC §11): centers, villages / party units, positions, committees, and the personal-origin lists
 * (governorates; their markaz / qism / city units). Callers (actions) check "settings.manage" first; every change is
 * audited (list names are not personal data).
 */

export interface StructureCount {
  label: string;
  value: number;
}

export interface StructureItem {
  id: number;
  name: string;
  /** Villages: the party center. Origin districts: the governorate. */
  parentId?: number;
  /** Origin districts only. */
  districtType?: OriginDistrictType;
  /** Secretariats only: the name at center level when it differs (أمانة المحافظة → أمانة المركز). */
  centerLevelName?: string | null;
  counts: StructureCount[];
  /** Why it can't be deleted (null = deletable). */
  inUse: string | null;
}

function joinReasons(parts: [number, string][]): string | null {
  const used = parts.filter(([n]) => n > 0).map(([, label]) => label);
  return used.length ? `مستخدم في: ${used.join("، ")}` : null;
}

const fullName = (kind: StructureKind, name: string, districtType?: OriginDistrictType) =>
  kind === "originDistrict" && districtType ? `${ORIGIN_DISTRICT_TYPE_LABELS[districtType]} ${name}` : name;

// ------------------------------------------------------------------------------------------- read

export async function listStructure(kind: StructureKind, filter: { parentId?: number } = {}): Promise<StructureItem[]> {
  switch (kind) {
    case "center": {
      const rows = await db.center.findMany({
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          _count: { select: { members: true, villages: true, activities: true, users: true, movesFrom: true, movesTo: true } },
        },
      });
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        counts: [
          { label: "عضو", value: r._count.members },
          { label: "قرية / وحدة", value: r._count.villages },
          { label: "فعالية", value: r._count.activities },
        ],
        inUse: joinReasons([
          [r._count.members, "أعضاء"],
          [r._count.villages, "قرى / وحدات حزبية"],
          [r._count.activities, "فعاليات"],
          [r._count.users, "صلاحيات مستخدمين"],
          [r._count.movesFrom + r._count.movesTo, "سجل نقل الأعضاء"],
        ]),
      }));
    }
    case "village": {
      const rows = await db.village.findMany({
        where: filter.parentId ? { centerId: filter.parentId } : {},
        orderBy: [{ center: { sortOrder: "asc" } }, { name: "asc" }],
        select: { id: true, name: true, centerId: true, _count: { select: { members: true, movesFrom: true, movesTo: true } } },
      });
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        parentId: r.centerId,
        counts: [{ label: "عضو", value: r._count.members }],
        inUse: joinReasons([
          [r._count.members, "أعضاء"],
          [r._count.movesFrom + r._count.movesTo, "سجل نقل الأعضاء"],
        ]),
      }));
    }
    case "position":
    case "committeeRole": {
      const args = {
        orderBy: [{ sortOrder: "asc" as const }, { id: "asc" as const }],
        select: { id: true, name: true, _count: { select: { members: true } } },
      };
      const rows = kind === "position" ? await db.partyPosition.findMany(args) : await db.committeeRole.findMany(args);
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        counts: [{ label: "عضو", value: r._count.members }],
        inUse: joinReasons([[r._count.members, "أعضاء"]]),
      }));
    }
    case "committee": {
      const rows = await db.committee.findMany({
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: { id: true, name: true, centerLevelName: true, _count: { select: { members: true } } },
      });
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        centerLevelName: r.centerLevelName,
        counts: [{ label: "عضو", value: r._count.members }],
        inUse: joinReasons([[r._count.members, "أعضاء"]]),
      }));
    }
    case "originGov": {
      const rows = await db.originGovernorate.findMany({
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: { id: true, name: true, _count: { select: { members: true, districts: true } } },
      });
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        counts: [
          { label: "مركز / قسم", value: r._count.districts },
          { label: "عضو", value: r._count.members },
        ],
        inUse: joinReasons([
          [r._count.districts, "مراكز وأقسام"],
          [r._count.members, "أعضاء"],
        ]),
      }));
    }
    case "originDistrict": {
      const rows = await db.originDistrict.findMany({
        where: filter.parentId ? { governorateId: filter.parentId } : {},
        orderBy: [{ governorate: { sortOrder: "asc" } }],
        select: { id: true, name: true, type: true, governorateId: true, _count: { select: { members: true } } },
      });
      // by governorate (DB order), then type, then Arabic name
      const groups = new Map<number, typeof rows>();
      for (const r of rows) groups.set(r.governorateId, [...(groups.get(r.governorateId) ?? []), r]);
      return [...groups.values()].flatMap(sortOriginDistricts).map((r) => ({
        id: r.id,
        name: r.name,
        parentId: r.governorateId,
        districtType: r.type,
        counts: [{ label: "عضو", value: r._count.members }],
        inUse: joinReasons([[r._count.members, "أعضاء"]]),
      }));
    }
  }
}

// ------------------------------------------------------------------------------------------- helpers

/** Same list, normalized names (so "أمانة الشباب" and "امانة الشباب" count as duplicates). */
async function existingNames(
  kind: StructureKind,
  parentId?: number,
  districtType?: OriginDistrictType,
): Promise<{ id: number; norm: string }[]> {
  const byName = (rows: { id: number; name: string }[]) => rows.map((r) => ({ id: r.id, norm: normalizeArabic(r.name) }));
  const byNorm = (rows: { id: number; nameNormalized: string }[]) => rows.map((r) => ({ id: r.id, norm: r.nameNormalized }));
  switch (kind) {
    case "center":
      return byName(await db.center.findMany({ select: { id: true, name: true } }));
    case "village":
      return byNorm(await db.village.findMany({ where: { centerId: parentId }, select: { id: true, nameNormalized: true } }));
    case "position":
      return byName(await db.partyPosition.findMany({ select: { id: true, name: true } }));
    case "committee": {
      // The center-level names count too: «أمانة المركز» can't also be another secretariat.
      const rows = await db.committee.findMany({ select: { id: true, name: true, centerLevelName: true } });
      return rows.flatMap((r) => [r.name, ...(r.centerLevelName ? [r.centerLevelName] : [])].map((name) => ({ id: r.id, norm: normalizeArabic(name) })));
    }
    case "committeeRole":
      return byName(await db.committeeRole.findMany({ select: { id: true, name: true } }));
    case "originGov":
      return byNorm(await db.originGovernorate.findMany({ select: { id: true, nameNormalized: true } }));
    case "originDistrict":
      return byNorm(
        await db.originDistrict.findMany({ where: { governorateId: parentId, type: districtType }, select: { id: true, nameNormalized: true } }),
      );
  }
}

async function assertUniqueName(
  kind: StructureKind,
  name: string,
  opts: { parentId?: number; districtType?: OriginDistrictType; exceptId?: number },
) {
  const norm = normalizeArabic(name);
  const clash = (await existingNames(kind, opts.parentId, opts.districtType)).find((r) => r.norm === norm && r.id !== opts.exceptId);
  if (clash) {
    throw new UserFacingError(
      kind === "village"
        ? "توجد قرية بنفس الاسم في هذا المركز"
        : kind === "originDistrict"
          ? `يوجد ${fullName(kind, name, opts.districtType)} في هذه المحافظة`
          : `يوجد ${STRUCTURE_LABELS[kind].one} بنفس الاسم`,
    );
  }
}

type FoundItem = { id: number; name: string; parentId?: number; districtType?: OriginDistrictType; centerLevelName?: string | null };

async function findItem(kind: StructureKind, id: number): Promise<FoundItem | null> {
  switch (kind) {
    case "center":
      return db.center.findUnique({ where: { id }, select: { id: true, name: true } });
    case "village": {
      const r = await db.village.findUnique({ where: { id }, select: { id: true, name: true, centerId: true } });
      return r && { id: r.id, name: r.name, parentId: r.centerId };
    }
    case "position":
      return db.partyPosition.findUnique({ where: { id }, select: { id: true, name: true } });
    case "committee":
      return db.committee.findUnique({ where: { id }, select: { id: true, name: true, centerLevelName: true } });
    case "committeeRole":
      return db.committeeRole.findUnique({ where: { id }, select: { id: true, name: true } });
    case "originGov":
      return db.originGovernorate.findUnique({ where: { id }, select: { id: true, name: true } });
    case "originDistrict": {
      const r = await db.originDistrict.findUnique({ where: { id }, select: { id: true, name: true, governorateId: true, type: true } });
      return r && { id: r.id, name: r.name, parentId: r.governorateId, districtType: r.type };
    }
  }
}

const ENTITY: Record<StructureKind, string> = {
  center: "Center",
  village: "Village",
  position: "PartyPosition",
  committee: "Committee",
  committeeRole: "CommitteeRole",
  originGov: "OriginGovernorate",
  originDistrict: "OriginDistrict",
};

async function parentName(kind: StructureKind, parentId: number | undefined): Promise<string> {
  if (!hasParent(kind)) return "";
  const parent = !parentId
    ? null
    : kind === "village"
      ? await db.center.findUnique({ where: { id: parentId }, select: { name: true } })
      : await db.originGovernorate.findUnique({ where: { id: parentId }, select: { name: true } });
  if (!parent) throw new UserFacingError(kind === "village" ? "المركز غير موجود" : "المحافظة غير موجودة");
  return parent.name;
}

// ------------------------------------------------------------------------------------------- write

export async function createStructureItem(
  actor: SessionUser,
  kind: StructureKind,
  name: string,
  parentId?: number,
  districtType?: OriginDistrictType,
): Promise<number> {
  const parent = await parentName(kind, parentId);
  await assertUniqueName(kind, name, { parentId, districtType });

  let id: number;
  switch (kind) {
    case "center": {
      const max = await db.center.aggregate({ _max: { sortOrder: true } });
      id = (await db.center.create({ data: { name, sortOrder: (max._max.sortOrder ?? 0) + 1 } })).id;
      break;
    }
    case "village":
      id = (await db.village.create({ data: { name, nameNormalized: normalizeArabic(name), centerId: parentId! } })).id;
      break;
    case "position": {
      const max = await db.partyPosition.aggregate({ _max: { sortOrder: true } });
      id = (await db.partyPosition.create({ data: { name, sortOrder: (max._max.sortOrder ?? 0) + 1 } })).id;
      break;
    }
    case "committee": {
      const max = await db.committee.aggregate({ _max: { sortOrder: true } });
      id = (await db.committee.create({ data: { name, sortOrder: (max._max.sortOrder ?? 0) + 1 } })).id;
      break;
    }
    case "committeeRole": {
      const max = await db.committeeRole.aggregate({ _max: { sortOrder: true } });
      id = (await db.committeeRole.create({ data: { name, sortOrder: (max._max.sortOrder ?? 0) + 1 } })).id;
      break;
    }
    case "originGov": {
      const max = await db.originGovernorate.aggregate({ _max: { sortOrder: true } });
      id = (await db.originGovernorate.create({ data: { name, nameNormalized: normalizeArabic(name), sortOrder: (max._max.sortOrder ?? 0) + 1 } })).id;
      break;
    }
    case "originDistrict":
      id = (
        await db.originDistrict.create({
          data: { name, nameNormalized: normalizeArabic(name), governorateId: parentId!, type: districtType! },
        })
      ).id;
      break;
  }
  await logAudit({
    actorId: actor.id,
    action: "settings.create",
    entityType: ENTITY[kind],
    entityId: String(id),
    summary: `إضافة ${STRUCTURE_LABELS[kind].one}: ${fullName(kind, name, districtType)}${parent ? ` (${kind === "village" ? "مركز" : "محافظة"} ${parent})` : ""}`,
  });
  return id;
}

/**
 * Rename; origin districts may also change their type (مركز / قسم / مدينة), secretariats their center-level name
 * (undefined = keep it, "" = remove it).
 */
export async function renameStructureItem(
  actor: SessionUser,
  kind: StructureKind,
  id: number,
  name: string,
  newType?: OriginDistrictType,
  newCenterLevelName?: string,
): Promise<void> {
  const item = await findItem(kind, id);
  if (!item) throw new UserFacingError("العنصر غير موجود");
  const districtType = kind === "originDistrict" ? (newType ?? item.districtType) : undefined;
  const centerLevelName = kind === "committee" ? (newCenterLevelName === undefined ? (item.centerLevelName ?? null) : newCenterLevelName || null) : undefined;
  if (item.name === name && districtType === item.districtType && centerLevelName === item.centerLevelName) return;
  if (centerLevelName && normalizeArabic(centerLevelName) === normalizeArabic(name)) {
    throw new UserFacingError("اسم مستوى المركز هو نفس الاسم: اتركه فارغًا");
  }
  await assertUniqueName(kind, name, { parentId: item.parentId, districtType, exceptId: id });
  if (centerLevelName) await assertUniqueName(kind, centerLevelName, { exceptId: id });

  switch (kind) {
    case "center":
      await db.center.update({ where: { id }, data: { name } });
      break;
    case "village":
      await db.village.update({ where: { id }, data: { name, nameNormalized: normalizeArabic(name) } });
      break;
    case "position":
      await db.partyPosition.update({ where: { id }, data: { name } });
      break;
    case "committee":
      await db.committee.update({ where: { id }, data: { name, centerLevelName } });
      break;
    case "committeeRole":
      await db.committeeRole.update({ where: { id }, data: { name } });
      break;
    case "originGov":
      await db.originGovernorate.update({ where: { id }, data: { name, nameNormalized: normalizeArabic(name) } });
      break;
    case "originDistrict":
      await db.originDistrict.update({ where: { id }, data: { name, nameNormalized: normalizeArabic(name), type: districtType } });
      break;
  }
  await logAudit({
    actorId: actor.id,
    action: "settings.rename",
    entityType: ENTITY[kind],
    entityId: String(id),
    summary: `تعديل ${STRUCTURE_LABELS[kind].one}: ${fullName(kind, item.name, item.districtType)} ← ${fullName(kind, name, districtType)}${
      kind === "committee" && centerLevelName !== item.centerLevelName ? ` (على مستوى المركز: ${centerLevelName ?? "نفس الاسم"})` : ""
    }`,
  });
}

/** Swap with the neighbour above/below. No-op at the ends. */
export async function moveStructureItem(actor: SessionUser, kind: StructureKind, id: number, direction: "up" | "down"): Promise<void> {
  if (!isReorderable(kind)) throw new UserFacingError("هذه القائمة مرتبة أبجديًا");
  const list = (await listOrder(kind)).map((r) => r.id);
  const i = list.indexOf(id);
  if (i < 0) throw new UserFacingError("العنصر غير موجود");
  const j = direction === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j]!, list[i]!];

  // Rewrite 1..n so the order stays clean even if old sortOrders had gaps or ties.
  await db.$transaction(list.map((itemId, index) => updateOrder(kind, itemId, index + 1)));
  const item = await findItem(kind, id);
  await logAudit({
    actorId: actor.id,
    action: "settings.reorder",
    entityType: ENTITY[kind],
    entityId: String(id),
    summary: `تغيير ترتيب ${STRUCTURE_LABELS[kind].one}: ${item?.name ?? ""}`,
    details: { direction },
  });
}

function listOrder(kind: StructureKind) {
  const args = { orderBy: [{ sortOrder: "asc" as const }, { id: "asc" as const }], select: { id: true } };
  if (kind === "center") return db.center.findMany(args);
  if (kind === "position") return db.partyPosition.findMany(args);
  if (kind === "originGov") return db.originGovernorate.findMany(args);
  if (kind === "committeeRole") return db.committeeRole.findMany(args);
  return db.committee.findMany(args);
}

function updateOrder(kind: StructureKind, id: number, sortOrder: number) {
  if (kind === "center") return db.center.update({ where: { id }, data: { sortOrder } });
  if (kind === "position") return db.partyPosition.update({ where: { id }, data: { sortOrder } });
  if (kind === "originGov") return db.originGovernorate.update({ where: { id }, data: { sortOrder } });
  if (kind === "committeeRole") return db.committeeRole.update({ where: { id }, data: { sortOrder } });
  return db.committee.update({ where: { id }, data: { sortOrder } });
}

/** Deleting is only allowed when nothing refers to the item (SPEC §11). */
export async function deleteStructureItem(actor: SessionUser, kind: StructureKind, id: number): Promise<void> {
  // Re-check usage on the server at delete time (the page's "in use" flag may be stale).
  // If something starts using it in between, the DB's Restrict foreign keys still refuse the delete.
  const item = (await listStructure(kind)).find((r) => r.id === id);
  if (!item) throw new UserFacingError("العنصر غير موجود");
  if (item.inUse) throw new UserFacingError(`لا يمكن الحذف — ${item.inUse}`);

  switch (kind) {
    case "center":
      await db.center.delete({ where: { id } });
      break;
    case "village":
      await db.village.delete({ where: { id } });
      break;
    case "position":
      await db.partyPosition.delete({ where: { id } });
      break;
    case "committee":
      await db.committee.delete({ where: { id } });
      break;
    case "committeeRole":
      await db.committeeRole.delete({ where: { id } });
      break;
    case "originGov":
      await db.originGovernorate.delete({ where: { id } });
      break;
    case "originDistrict":
      await db.originDistrict.delete({ where: { id } });
      break;
  }
  await logAudit({
    actorId: actor.id,
    action: "settings.delete",
    entityType: ENTITY[kind],
    entityId: String(id),
    summary: `حذف ${STRUCTURE_LABELS[kind].one}: ${fullName(kind, item.name, item.districtType)}`,
  });
}
