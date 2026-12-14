import "server-only";
import { Prisma } from "@prisma/client";
import { normalizeArabic } from "@/lib/arabic";
import { decryptNationalId, encryptNationalId, hashNationalId, nationalIdLast4 } from "@/lib/crypto";
import { toIsoDate } from "@/lib/dates";
import { diffMember, named, plain, type MemberSnapshot } from "@/lib/member-history";
import { NO_CENTER_LABEL, originDistrictLabel, type MembershipStatus } from "@/lib/member-labels";
import { isOldEnoughAt, MIN_MEMBER_AGE } from "@/lib/national-id";
import { isInScope, type SessionUser } from "@/lib/permissions";
import { SECRETARIAT_GOVERNORATE, secretariatLevelText } from "@/lib/secretariat";
import { CONSENT_BEFORE_BIRTH, type MemberData, type SyndicateData } from "@/lib/validation/member";
import { logAudit } from "../audit";
import { db } from "../db";
import { deletePhoto, processPhoto, savePhoto } from "../photos";
import { FieldError, UserFacingError } from "../result";
import { codeLabel, loadMemberInScope, type MemberRow } from "./access";
import { countNationalIdCheck, releaseNationalIdCheck } from "./national-id-checks";
import { EditConflictError, memberVersion } from "./version";
import { discardIdCardFiles, lockIdCardPaths, storeIdCardUploads, type IdCardPaths, type IdCardUploads } from "./id-card-service";

/**
 * Members (SPEC §5, §6, §6A). Callers check the permission first ("member.write", "member.setStatus",
 * "nationalId.reveal"); this module checks SCOPE on every single-record access and on the target center.
 * Audit rows carry field names / party codes only; old→new values go to MemberChangeLog for allow-listed fields only.
 */

type Tx = Prisma.TransactionClient;

export { codeLabel, loadMemberInScope };

// ---------------------------------------------------------------------------------------------
// Reference checks, duplicates
// ---------------------------------------------------------------------------------------------

async function checkReferences(user: SessionUser, d: MemberData, current?: MemberRow) {
  // Scope: a scoped user can't pick a center outside their list, nor leave it empty (أمانة المحافظة = all-centers users).
  if (!isInScope(user, d.centerId)) {
    throw new FieldError(
      "centerId",
      d.centerId === null
        ? "أعضاء أمانة المحافظة (بدون مركز) يسجلهم مسؤولو كل المراكز فقط — اختر المركز الحزبي"
        : current
          ? "لا يمكنك نقل العضو إلى مركز خارج نطاقك"
          : "لا يمكنك إضافة أعضاء في هذا المركز",
    );
  }
  const [center, unit, position, committee, committeeCenter, committeeRole, governorate, district] = await Promise.all([
    d.centerId ? db.center.findUnique({ where: { id: d.centerId }, select: { id: true } }) : null,
    d.partyUnitId ? db.village.findUnique({ where: { id: d.partyUnitId }, select: { centerId: true } }) : null,
    db.partyPosition.findUnique({ where: { id: d.positionId }, select: { id: true } }),
    d.committeeId ? db.committee.findUnique({ where: { id: d.committeeId }, select: { id: true } }) : null,
    // The secretariat's level may be ANY center (information only): no scope check here.
    d.committeeCenterId ? db.center.findUnique({ where: { id: d.committeeCenterId }, select: { id: true } }) : null,
    d.committeeRoleId ? db.committeeRole.findUnique({ where: { id: d.committeeRoleId }, select: { id: true } }) : null,
    db.originGovernorate.findUnique({ where: { id: d.originGovernorateId }, select: { id: true } }),
    d.originDistrictId ? db.originDistrict.findUnique({ where: { id: d.originDistrictId }, select: { governorateId: true } }) : null,
  ]);
  if (d.centerId && !center) throw new FieldError("centerId", "المركز غير موجود");
  if (d.partyUnitId && (!d.centerId || !unit || unit.centerId !== d.centerId)) {
    throw new FieldError("partyUnitId", "الوحدة الحزبية لا تتبع المركز الحزبي المختار");
  }
  if (!governorate) throw new FieldError("originGovernorateId", "المحافظة غير موجودة");
  if (d.originDistrictId && (!district || district.governorateId !== d.originGovernorateId)) {
    throw new FieldError("originDistrictId", "المركز / القسم لا يتبع المحافظة المختارة");
  }
  if (!position) throw new FieldError("positionId", "المنصب غير موجود");
  if (d.committeeId && !committee) throw new FieldError("committeeId", "الأمانة غير موجودة");
  if (d.committeeCenterId && !committeeCenter) throw new FieldError("committeeLevel", "المركز المختار لمستوى الأمانة غير موجود");
  if (d.committeeRoleId && !committeeRole) throw new FieldError("committeeRoleId", "الدور غير موجود");
}

function memberLink(user: SessionUser, other: { id: string; centerId: number | null }) {
  return isInScope(user, other.centerId) ? { href: `/members/${other.id}`, label: "فتح ملف العضو المسجل" } : undefined;
}

/** SPEC §5.2 hard blocks: same national ID or party code (when filled). Runs WITHOUT scope; links only when in scope. */
async function checkHardDuplicates(user: SessionUser, nationalIdHash: string | null, partyCode: string | null, excludeId?: string) {
  const not = excludeId ? { id: { not: excludeId } } : {};
  const [byId, byCode] = await Promise.all([
    nationalIdHash ? db.member.findFirst({ where: { nationalIdHash, ...not }, select: { id: true, centerId: true } }) : null,
    partyCode ? db.member.findFirst({ where: { partyCode, ...not }, select: { id: true, centerId: true } }) : null,
  ]);
  if (byId) {
    await logAudit({ actorId: user.id, action: "nationalId.duplicate", entityType: "Member", summary: "رقم قومي مسجل بالفعل في استمارة عضو" });
    const link = memberLink(user, byId);
    throw new FieldError("nationalId", link ? "هذا الرقم القومي مسجل بالفعل لعضو آخر" : "هذا الرقم القومي مسجل بالفعل (خارج نطاقك)", link);
  }
  if (byCode) {
    const link = memberLink(user, byCode);
    throw new FieldError("partyCode", link ? "كود الحزب مستخدم بالفعل لعضو آخر" : "كود الحزب مستخدم بالفعل (خارج نطاقك)", link);
  }
}

export interface NameMatch {
  id: string;
  partyCode: string | null;
}

/** SPEC §5.2 warning: same normalized name in the same center (or both أمانة المحافظة); that center is in scope. */
async function findSameName(nameNormalized: string, centerId: number | null, excludeId?: string): Promise<NameMatch[]> {
  return db.member.findMany({
    where: { nameNormalized, centerId, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true, partyCode: true },
    take: 5,
  });
}

/** Unique-index race (two saves at once): turn P2002 into the same field message as the pre-check. */
function mapUniqueRace(e: unknown): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
    const target = String((e.meta as { target?: unknown } | undefined)?.target ?? "");
    if (target.includes("nationalIdHash")) throw new FieldError("nationalId", "هذا الرقم القومي مسجل بالفعل لعضو آخر");
    if (target.includes("partyCode")) throw new FieldError("partyCode", "كود الحزب مستخدم بالفعل لعضو آخر");
  }
  throw e;
}

// ---------------------------------------------------------------------------------------------
// Snapshots for the change log
// ---------------------------------------------------------------------------------------------

const ids = (...v: (number | null)[]) => v.filter((x): x is number => x !== null);

async function referenceNames(ids: {
  centerIds: number[];
  unitIds: number[];
  positionIds: number[];
  committeeIds: number[];
  roleIds: number[];
  governorateIds: number[];
  districtIds: number[];
}) {
  const [centers, units, positions, committees, roles, governorates, districts] = await Promise.all([
    db.center.findMany({ where: { id: { in: ids.centerIds } }, select: { id: true, name: true } }),
    db.village.findMany({ where: { id: { in: ids.unitIds } }, select: { id: true, name: true } }),
    db.partyPosition.findMany({ where: { id: { in: ids.positionIds } }, select: { id: true, name: true } }),
    db.committee.findMany({ where: { id: { in: ids.committeeIds } }, select: { id: true, name: true } }),
    db.committeeRole.findMany({ where: { id: { in: ids.roleIds } }, select: { id: true, name: true } }),
    db.originGovernorate.findMany({ where: { id: { in: ids.governorateIds } }, select: { id: true, name: true } }),
    db.originDistrict.findMany({ where: { id: { in: ids.districtIds } }, select: { id: true, name: true, type: true } }),
  ]);
  const map = (rows: { id: number; name: string }[]) => new Map(rows.map((r) => [r.id, r.name]));
  return {
    centers: map(centers),
    units: map(units),
    positions: map(positions),
    committees: map(committees),
    roles: map(roles),
    governorates: map(governorates),
    districts: new Map(districts.map((r) => [r.id, originDistrictLabel(r)])),
  };
}
type Names = Awaited<ReturnType<typeof referenceNames>>;

type SnapshotSource = Pick<
  MemberRow,
  | "fullName" | "nationalIdHash" | "birthDate" | "gender" | "partyCode" | "phone" | "phone2" | "centerId"
  | "originGovernorateId" | "originDistrictId" | "originDistrictOther" | "originVillage" | "address" | "positionId" | "committeeId" | "committeeCenterId" | "committeeRoleId" | "occupationStatus" | "jobTitle" | "employer" | "university" | "faculty"
  | "academicYear" | "graduationYear" | "qualification" | "educationLevel" | "joinDate" | "status" | "photoPath" | "notes"
  | "consentDate" | "consentMethod" | "formType" | "partyUnitId" | "email" | "idIssueDate" | "idExpiryDate"
  | "maritalStatus" | "militaryStatus" | "higherDegrees" | "employerAddress" | "hasPreviousParty" | "prevPartyName"
  | "prevPartyJoinDate" | "prevPartyPosition" | "prevPartyEndDate" | "wasParliamentMember" | "parliamentDistrict"
  | "parliamentTerm" | "hasAwards" | "awardBody" | "awardDate" | "feeAmount" | "feePaidDate" | "feeReceiptNumber"
  | "attReceiptCopy" | "attIdCopy" | "attCouncilCardCopy" | "idCardFrontPath" | "idCardBackPath"
> & { syndicates: SyndicateData[] };

function snapshot(m: SnapshotSource, n: Names): MemberSnapshot {
  const iso = (d: Date | null) => (d ? toIsoDate(d) : null);
  // Syndicates: names (allow-listed, values stored) and membership numbers (sensitive, "changed" only) are two fields.
  const synNames = m.syndicates.map((x) => x.institutionName).join("، ");
  const synNumbers = m.syndicates.map((x) => `${x.institutionName}:${x.membershipNumber ?? ""}`).join("|");
  return {
    fullName: plain(m.fullName),
    nationalId: plain(m.nationalIdHash),
    birthDate: plain(iso(m.birthDate)),
    gender: plain(m.gender),
    partyCode: plain(m.partyCode),
    phone: plain(m.phone),
    phone2: plain(m.phone2),
    // No center = أمانة المحافظة: compared as an empty key, shown with its label.
    centerId: m.centerId === null ? { key: null, text: NO_CENTER_LABEL } : named(m.centerId, n.centers.get(m.centerId)),
    originGovernorateId: named(m.originGovernorateId, n.governorates.get(m.originGovernorateId)),
    originDistrictId: named(m.originDistrictId, m.originDistrictId ? n.districts.get(m.originDistrictId) : null),
    originDistrictOther: plain(m.originDistrictOther),
    originVillage: plain(m.originVillage),
    address: plain(m.address),
    positionId: named(m.positionId, n.positions.get(m.positionId)),
    committeeId: named(m.committeeId, m.committeeId ? n.committees.get(m.committeeId) : null),
    // Level: compared as the center id (or SECRETARIAT_GOVERNORATE), shown as the center name / «المحافظة».
    committeeLevel:
      m.committeeId === null
        ? { key: null, text: null }
        : m.committeeCenterId === null
          ? { key: SECRETARIAT_GOVERNORATE, text: secretariatLevelText(null) }
          : named(m.committeeCenterId, n.centers.get(m.committeeCenterId)),
    committeeRoleId: named(m.committeeRoleId, m.committeeRoleId ? n.roles.get(m.committeeRoleId) : null),
    occupationStatus: plain(m.occupationStatus),
    jobTitle: plain(m.jobTitle),
    employer: plain(m.employer),
    university: plain(m.university),
    faculty: plain(m.faculty),
    academicYear: plain(m.academicYear),
    graduationYear: plain(m.graduationYear),
    qualification: plain(m.qualification),
    educationLevel: plain(m.educationLevel),
    joinDate: plain(iso(m.joinDate)),
    status: plain(m.status),
    photo: plain(m.photoPath),
    notes: plain(m.notes),
    consentDate: plain(iso(m.consentDate)),
    consentMethod: plain(m.consentMethod),
    formType: plain(m.formType),
    partyUnitId: named(m.partyUnitId, m.partyUnitId ? n.units.get(m.partyUnitId) : null),
    email: plain(m.email),
    idCardFront: plain(m.idCardFrontPath), // compared by file name, logged as "changed" only
    idCardBack: plain(m.idCardBackPath),
    idIssueDate: plain(iso(m.idIssueDate)),
    idExpiryDate: plain(iso(m.idExpiryDate)),
    maritalStatus: plain(m.maritalStatus),
    militaryStatus: plain(m.militaryStatus),
    higherDegrees: plain(m.higherDegrees),
    employerAddress: plain(m.employerAddress),
    hasPreviousParty: plain(String(m.hasPreviousParty)),
    prevPartyName: plain(m.prevPartyName),
    prevPartyJoinDate: plain(iso(m.prevPartyJoinDate)),
    prevPartyPosition: plain(m.prevPartyPosition),
    prevPartyEndDate: plain(iso(m.prevPartyEndDate)),
    wasParliamentMember: plain(String(m.wasParliamentMember)),
    parliamentDistrict: plain(m.parliamentDistrict),
    parliamentTerm: plain(m.parliamentTerm),
    hasAwards: plain(String(m.hasAwards)),
    awardBody: plain(m.awardBody),
    awardDate: plain(iso(m.awardDate)),
    syndicates: plain(synNames),
    syndicateNumbers: { key: synNumbers || null, text: null },
    feeAmount: plain(m.feeAmount === null ? null : Number(m.feeAmount).toFixed(2)),
    feePaidDate: plain(iso(m.feePaidDate)),
    feeReceiptNumber: plain(m.feeReceiptNumber),
    attReceiptCopy: plain(String(m.attReceiptCopy)),
    attIdCopy: plain(String(m.attIdCopy)),
    attCouncilCardCopy: plain(String(m.attCouncilCardCopy)),
  };
}

/** SPEC §5: military service is recorded for males only (the DB CHECK refuses it too). */
function checkMilitary(d: MemberData, gender: string) {
  if (d.militaryStatus && gender !== "MALE") throw new FieldError("militaryStatus", "الخدمة العسكرية تُسجل للذكور فقط");
}

const sameSyndicates = (a: SyndicateData[], b: SyndicateData[]) =>
  a.length === b.length && a.every((x, i) => x.institutionName === b[i]!.institutionName && x.membershipNumber === b[i]!.membershipNumber);

// ---------------------------------------------------------------------------------------------
// Create / update
// ---------------------------------------------------------------------------------------------

export type SaveResult =
  | { kind: "saved"; id: string; changedFields: string[] }
  | { kind: "duplicateName"; matches: NameMatch[] };

/** Fields written from the form (everything except national ID, consent and bookkeeping). */
export function formColumns(d: MemberData) {
  return {
    fullName: d.fullName,
    nameNormalized: normalizeArabic(d.fullName),
    partyCode: d.partyCode,
    phone: d.phone,
    phone2: d.phone2,
    centerId: d.centerId,
    originGovernorateId: d.originGovernorateId,
    originDistrictId: d.originDistrictId,
    originDistrictOther: d.originDistrictOther,
    originVillage: d.originVillage,
    address: d.address,
    positionId: d.positionId,
    committeeId: d.committeeId,
    committeeCenterId: d.committeeCenterId,
    committeeRoleId: d.committeeRoleId,
    occupationStatus: d.occupationStatus,
    jobTitle: d.jobTitle,
    employer: d.employer,
    university: d.university,
    faculty: d.faculty,
    academicYear: d.academicYear,
    graduationYear: d.graduationYear,
    qualification: d.qualification,
    educationLevel: d.educationLevel,
    joinDate: d.joinDate,
    notes: d.notes,
    formType: d.formType,
    partyUnitId: d.partyUnitId,
    email: d.email,
    idIssueDate: d.idIssueDate,
    idExpiryDate: d.idExpiryDate,
    maritalStatus: d.maritalStatus,
    militaryStatus: d.militaryStatus,
    higherDegrees: d.higherDegrees,
    employerAddress: d.employerAddress,
    hasPreviousParty: d.hasPreviousParty,
    prevPartyName: d.prevPartyName,
    prevPartyJoinDate: d.prevPartyJoinDate,
    prevPartyPosition: d.prevPartyPosition,
    prevPartyEndDate: d.prevPartyEndDate,
    wasParliamentMember: d.wasParliamentMember,
    parliamentDistrict: d.parliamentDistrict,
    parliamentTerm: d.parliamentTerm,
    hasAwards: d.hasAwards,
    awardBody: d.awardBody,
    awardDate: d.awardDate,
    ...d.attachments,
    // Fee only when this user may enter it (undefined = leave the stored values alone).
    ...(d.fee ? { feeAmount: d.fee.amount === null ? null : new Prisma.Decimal(d.fee.amount), feePaidDate: d.fee.paidDate, feeReceiptNumber: d.fee.receiptNumber } : {}),
  };
}

export async function createMember(actor: SessionUser, d: MemberData, photo?: File | null, idCard: IdCardUploads = {}): Promise<SaveResult> {
  if (!d.nationalId || !d.birthDate || !d.gender) throw new FieldError("nationalId", "الرقم القومي مطلوب");
  if (!d.consentDate || !d.consentMethod) throw new FieldError("consentDate", "تاريخ موافقة العضو مطلوب");
  checkMilitary(d, d.gender);
  await checkReferences(actor, d);
  const nationalIdHash = hashNationalId(d.nationalId);
  await countNationalIdCheck(actor, nationalIdHash);
  await checkHardDuplicates(actor, nationalIdHash, d.partyCode);
  const columns = formColumns(d);
  if (!d.confirmDuplicateName) {
    const matches = await findSameName(columns.nameNormalized, d.centerId);
    if (matches.length) return { kind: "duplicateName", matches };
  }

  // Images are validated and saved first; if the insert then fails, the files are removed again.
  const photoBytes = photo && photo.size > 0 ? await processPhoto(photo) : null;
  const cards = await storeIdCardUploads(idCard);
  let photoName: string | null = null;
  try {
    photoName = photoBytes ? await savePhoto(photoBytes) : null;
    const created = await db.$transaction(async (tx) => {
      const m = await tx.member.create({
        data: {
          ...columns,
          ...cards,
          attIdCopy: columns.attIdCopy || hasBothSides(cards),
          nationalIdEncrypted: encryptNationalId(d.nationalId!),
          nationalIdHash,
          nationalIdLast4: nationalIdLast4(d.nationalId!),
          birthDate: d.birthDate!,
          gender: d.gender!,
          status: "ACTIVE",
          photoPath: photoName,
          consentDate: d.consentDate,
          consentMethod: d.consentMethod,
          consentRecordedById: actor.id,
          createdById: actor.id,
          updatedById: actor.id,
          syndicates: { create: d.syndicates },
        },
        select: { id: true },
      });
      await logAudit(
        {
          actorId: actor.id,
          action: "member.create",
          entityType: "Member",
          entityId: m.id,
          summary: `إضافة عضو جديد (${codeLabel(d.partyCode)})`,
          details: { partyCode: d.partyCode, centerId: d.centerId, photo: !!photoName, idCardSides: cardSides(cards), duplicateNameConfirmed: d.confirmDuplicateName },
        },
        tx,
      );
      return m;
    });
    releaseNationalIdCheck(actor, nationalIdHash);
    return { kind: "saved", id: created.id, changedFields: [] };
  } catch (e) {
    await Promise.all([deletePhoto(photoName), discardIdCardFiles(cards)]);
    return mapUniqueRace(e);
  }
}

const hasBothSides = (p: Partial<IdCardPaths>) => !!p.idCardFrontPath && !!p.idCardBackPath;
const cardSides = (p: Partial<IdCardPaths>) => [...(p.idCardFrontPath ? ["front"] : []), ...(p.idCardBackPath ? ["back"] : [])];

/** `version`: what the edit page was opened with (getMemberFormValues). Older than the stored data → EditConflictError. */
export async function updateMember(actor: SessionUser, id: string, d: MemberData, idCard: IdCardUploads = {}, version?: string): Promise<SaveResult> {
  const current = await loadMemberInScope(actor, id);
  const currentSyndicates = await db.memberSyndicate.findMany({
    where: { memberId: id },
    orderBy: { id: "asc" },
    select: { institutionName: true, membershipNumber: true },
  });
  if (version !== undefined && version !== memberVersion(current, currentSyndicates)) throw new EditConflictError();
  checkMilitary(d, d.gender ?? current.gender);
  await checkReferences(actor, d, current);

  const centerChanged = d.centerId !== current.centerId;
  if (centerChanged && !d.moveReason) throw new FieldError("moveReason", "اكتب سبب نقل العضو إلى مركز آخر");
  // Leaving the member's current party center out of scope is checked in checkReferences (target) and
  // loadMemberInScope (source).
  if (current.consentDate && !d.consentDate) throw new FieldError("consentDate", "لا يمكن حذف الموافقة بعد تسجيلها");

  const birthDate = d.birthDate ?? current.birthDate;
  if (!isOldEnoughAt(birthDate, d.joinDate)) {
    throw new FieldError("joinDate", `يجب أن يكون عمر العضو ${MIN_MEMBER_AGE.toLocaleString("ar-EG")} سنة على الأقل في تاريخ الانضمام`);
  }
  if (d.consentDate && d.consentDate < birthDate) throw new FieldError("consentDate", CONSENT_BEFORE_BIRTH);
  const newHash = d.nationalId ? hashNationalId(d.nationalId) : null;
  if (newHash && newHash !== current.nationalIdHash) await countNationalIdCheck(actor, newHash);
  await checkHardDuplicates(actor, newHash !== current.nationalIdHash ? newHash : null, d.partyCode, id);

  const columns = formColumns(d);
  const nameOrCenterChanged = columns.nameNormalized !== current.nameNormalized || centerChanged;
  if (nameOrCenterChanged && !d.confirmDuplicateName) {
    const matches = await findSameName(columns.nameNormalized, d.centerId, id);
    if (matches.length) return { kind: "duplicateName", matches };
  }

  const idChanged = newHash !== null && newHash !== current.nationalIdHash;
  const consentChanged =
    (d.consentDate ? toIsoDate(d.consentDate) : null) !== (current.consentDate ? toIsoDate(current.consentDate) : null) ||
    d.consentMethod !== current.consentMethod;
  const names = await referenceNames({
    centerIds: ids(current.centerId, d.centerId, current.committeeCenterId, d.committeeCenterId),
    unitIds: ids(current.partyUnitId, d.partyUnitId),
    positionIds: [current.positionId, d.positionId],
    committeeIds: ids(current.committeeId, d.committeeId),
    roleIds: ids(current.committeeRoleId, d.committeeRoleId),
    governorateIds: [current.originGovernorateId, d.originGovernorateId],
    districtIds: ids(current.originDistrictId, d.originDistrictId),
  });
  // Last step before the transaction: the new ID card files (removed again if the save fails).
  const cards = await storeIdCardUploads(idCard);
  if (hasBothSides({ idCardFrontPath: current.idCardFrontPath, idCardBackPath: current.idCardBackPath, ...cards })) columns.attIdCopy = true;
  const next: SnapshotSource = {
    ...current,
    ...columns,
    ...cards,
    syndicates: d.syndicates,
    nationalIdHash: idChanged ? newHash! : current.nationalIdHash,
    birthDate,
    gender: d.gender ?? current.gender,
    consentDate: d.consentDate,
    consentMethod: d.consentMethod,
  };
  const changes = diffMember(snapshot({ ...current, syndicates: currentSyndicates }, names), snapshot(next, names));
  const syndicatesChanged = !sameSyndicates(currentSyndicates, d.syndicates);
  if (!changes.length) return { kind: "saved", id, changedFields: [] };
  const partyUnitChanged = d.partyUnitId !== current.partyUnitId;

  const replaced: Partial<IdCardPaths> = {};
  try {
    await db.$transaction(async (tx: Tx) => {
      if (cardSides(cards).length) {
        const stored = await lockIdCardPaths(tx, id);
        if (cards.idCardFrontPath) replaced.idCardFrontPath = stored.idCardFrontPath;
        if (cards.idCardBackPath) replaced.idCardBackPath = stored.idCardBackPath;
      }
      const { count } = await tx.member.updateMany({
        where: { id, updatedAt: current.updatedAt }, // somebody saved between the check above and here
        data: {
          ...columns,
          ...cards,
          ...(idChanged
            ? {
                nationalIdEncrypted: encryptNationalId(d.nationalId!),
                nationalIdHash: newHash!,
                nationalIdLast4: nationalIdLast4(d.nationalId!),
                birthDate,
                gender: d.gender!,
              }
            : {}),
          consentDate: d.consentDate,
          consentMethod: d.consentMethod,
          ...(consentChanged ? { consentRecordedById: actor.id } : {}),
          updatedById: actor.id,
        },
      });
      if (count === 0) throw new EditConflictError();
      if (syndicatesChanged) {
        await tx.memberSyndicate.deleteMany({ where: { memberId: id } });
        await tx.memberSyndicate.createMany({ data: d.syndicates.map((x) => ({ ...x, memberId: id })) });
      }
      await tx.memberChangeLog.createMany({ data: changes.map((c) => ({ ...c, memberId: id, changedById: actor.id })) });
      if (centerChanged || partyUnitChanged) {
        await tx.memberCenterHistory.create({
          data: {
            memberId: id,
            fromCenterId: current.centerId,
            toCenterId: d.centerId,
            fromPartyUnitId: current.partyUnitId,
            toPartyUnitId: d.partyUnitId,
            movedById: actor.id,
            reason: d.moveReason,
          },
        });
      }
      await logAudit(
        {
          actorId: actor.id,
          action: "member.update",
          entityType: "Member",
          entityId: id,
          summary: centerChanged ? `تعديل بيانات عضو ونقله لمركز آخر (${codeLabel(d.partyCode)})` : `تعديل بيانات عضو (${codeLabel(d.partyCode)})`,
          details: { fields: changes.map((c) => c.field), partyCode: d.partyCode },
        },
        tx,
      );
    });
  } catch (e) {
    await discardIdCardFiles(cards);
    return mapUniqueRace(e);
  }
  await discardIdCardFiles(replaced); // old images, after the commit
  return { kind: "saved", id, changedFields: changes.map((c) => c.field) };
}

// ---------------------------------------------------------------------------------------------
// Status, photo, national ID reveal
// ---------------------------------------------------------------------------------------------

export async function setMemberStatus(actor: SessionUser, id: string, status: MembershipStatus): Promise<boolean> {
  const current = await loadMemberInScope(actor, id);
  if (current.status === status) return false;
  await db.$transaction(async (tx) => {
    await tx.member.update({ where: { id }, data: { status, updatedById: actor.id } });
    await tx.memberChangeLog.create({
      data: { memberId: id, changedById: actor.id, field: "status", oldValue: current.status, newValue: status },
    });
    await logAudit(
      {
        actorId: actor.id,
        action: "member.status",
        entityType: "Member",
        entityId: id,
        summary: `${status === "ACTIVE" ? "تفعيل" : "إيقاف"} عضوية (${codeLabel(current.partyCode)})`,
        details: { status, partyCode: current.partyCode },
      },
      tx,
    );
  });
  return true;
}

/** Replace (file) or remove (null) the member's photo. The old file is deleted after the change is committed. */
export async function setMemberPhoto(actor: SessionUser, id: string, file: File | null): Promise<void> {
  const current = await loadMemberInScope(actor, id);
  if (!file && !current.photoPath) return;
  const newName = file ? await savePhoto(await processPhoto(file)) : null;
  try {
    await db.$transaction(async (tx) => {
      await tx.member.update({ where: { id }, data: { photoPath: newName, updatedById: actor.id } });
      await tx.memberChangeLog.create({ data: { memberId: id, changedById: actor.id, field: "photo" } });
      await logAudit(
        {
          actorId: actor.id,
          action: "member.photo",
          entityType: "Member",
          entityId: id,
          summary: `${newName ? "تغيير" : "حذف"} صورة عضو (${codeLabel(current.partyCode)})`,
          details: { partyCode: current.partyCode, removed: !newName },
        },
        tx,
      );
    });
  } catch (e) {
    await deletePhoto(newName);
    throw e;
  }
  await deletePhoto(current.photoPath);
}

/** Decrypt the full national ID for an allowed user. Every call is audited (SPEC §6). */
export async function revealNationalId(actor: SessionUser, id: string, purpose: "view" | "print" = "view"): Promise<string> {
  const m = await loadMemberInScope(actor, id);
  let value: string;
  try {
    value = decryptNationalId(m.nationalIdEncrypted);
  } catch {
    throw new UserFacingError("تعذر فك تشفير الرقم القومي. راجع مفاتيح التشفير.");
  }
  await logAudit({
    actorId: actor.id,
    action: purpose === "print" ? "member.printFullId" : "nationalId.reveal",
    entityType: "Member",
    entityId: id,
    summary: purpose === "print" ? `طباعة استمارة بالرقم القومي كاملاً (${codeLabel(m.partyCode)})` : `إظهار الرقم القومي لعضو (${codeLabel(m.partyCode)})`,
    details: { partyCode: m.partyCode },
  });
  return value;
}

