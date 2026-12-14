import "server-only";
import type { ActivityType, Prisma } from "@prisma/client";
import { todayInCairo, toIsoDate, yearsBetween } from "@/lib/dates";
import { originDistrictLabel, sortOriginDistricts, type IdCardSide, type OriginDistrictType } from "@/lib/member-labels";
import { maskFromParts } from "@/lib/national-id";
import { canSeeActivity, hasPermission, scopedCenterIds, seesAllCenters, type SessionUser } from "@/lib/permissions";
import type { Gender } from "@/lib/national-id";
import { SECRETARIAT_GOVERNORATE, secretariatLabel } from "@/lib/secretariat";
import { ORIGIN_DISTRICT_OTHER, type MemberFormField, type SyndicateData } from "@/lib/validation/member";
import { db } from "../db";
import { loadMemberInScope } from "./service";
import { memberVersion } from "./version";

/**
 * Read side for members. Field-level rules are applied HERE (data-shaping layer, ARCHITECTURE §4),
 * not only in the UI: phones need member.viewPhone; notes, move reasons and the text of correction requests need member.viewNotes,
 * the change log needs member.viewChangeLog, and the national ID is always masked.
 */

export interface FormOptions {
  /** Party centers in the user's scope. */
  centers: { id: number; name: string }[];
  /** Party units = villages of those centers. */
  partyUnits: { id: number; name: string; centerId: number }[];
  /** May the user leave the party center empty (أمانة المحافظة)? Only users who see all centers. */
  allowNoCenter: boolean;
  positions: { id: number; name: string }[];
  /** Secretariats (الأمانات النوعية), with their center-level name when it differs. */
  committees: { id: number; name: string; centerLevelName: string | null }[];
  /** Every center, for the secretariat's level: information only, not scope. */
  committeeCenters: { id: number; name: string }[];
  committeeRoles: { id: number; name: string }[];
  /** Personal origin: all governorates and their units (not scoped — this is where the member lives). */
  originGovernorates: { id: number; name: string }[];
  originDistricts: { id: number; governorateId: number; label: string }[];
}

/** Lists for the member form. Party centers (and their units) are limited to the user's scope. */
export async function memberFormOptions(user: SessionUser): Promise<FormOptions> {
  const ids = scopedCenterIds(user);
  const order = [{ sortOrder: "asc" as const }, { id: "asc" as const }];
  const [allCenters, partyUnits, positions, committees, committeeRoles, originGovernorates, districts] = await Promise.all([
    db.center.findMany({ orderBy: order, select: { id: true, name: true } }),
    db.village.findMany({ where: ids === null ? {} : { centerId: { in: ids } }, orderBy: [{ name: "asc" }], select: { id: true, name: true, centerId: true } }),
    db.partyPosition.findMany({ orderBy: order, select: { id: true, name: true } }),
    db.committee.findMany({ orderBy: order, select: { id: true, name: true, centerLevelName: true } }),
    db.committeeRole.findMany({ orderBy: order, select: { id: true, name: true } }),
    db.originGovernorate.findMany({ orderBy: order, select: { id: true, name: true } }),
    db.originDistrict.findMany({ select: { id: true, governorateId: true, type: true, name: true } }),
  ]);
  return {
    centers: ids === null ? allCenters : allCenters.filter((c) => ids.includes(c.id)),
    partyUnits,
    allowNoCenter: seesAllCenters(user),
    positions,
    committees,
    committeeCenters: allCenters,
    committeeRoles,
    originGovernorates,
    originDistricts: sortOriginDistricts(districts).map((d) => ({ id: d.id, governorateId: d.governorateId, label: originDistrictLabel(d) })),
  };
}

export interface MemberFormValues {
  values: Partial<Record<MemberFormField, string>>;
  maskedNationalId: string;
  hasConsent: boolean;
  hasPhoto: boolean;
  /** Which ID card sides are stored (never the images themselves). */
  idCardImages: Record<IdCardSide, boolean>;
  /** null = أمانة المحافظة */
  originalCenterId: number | null;
  fullName: string;
  gender: Gender;
  syndicates: SyndicateData[];
  /** sent back with the form: a save over somebody else's newer edit is refused */
  version: string;
}

/** Current values for the edit form. The national ID is NOT included (the field stays empty = keep). */
export async function getMemberFormValues(user: SessionUser, id: string): Promise<MemberFormValues> {
  const m = await loadMemberInScope(user, id);
  const s = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));
  const iso = (d: Date | null) => (d ? toIsoDate(d) : "");
  const yn = (b: boolean) => (b ? "yes" : "no");
  const on = (b: boolean) => (b ? "on" : "");
  const canFee = hasPermission(user, "member.viewFee");
  const syndicates = await db.memberSyndicate.findMany({
    where: { memberId: id },
    orderBy: { id: "asc" },
    select: { institutionName: true, membershipNumber: true },
  });
  return {
    values: {
      fullName: m.fullName,
      partyCode: s(m.partyCode),
      phone: m.phone,
      phone2: s(m.phone2),
      originGovernorateId: s(m.originGovernorateId),
      originDistrictId: m.originDistrictOther ? ORIGIN_DISTRICT_OTHER : s(m.originDistrictId),
      originDistrictOther: s(m.originDistrictOther),
      originVillage: s(m.originVillage),
      address: s(m.address),
      centerId: s(m.centerId),
      positionId: s(m.positionId),
      committeeId: s(m.committeeId),
      committeeLevel: m.committeeId === null ? "" : m.committeeCenterId === null ? SECRETARIAT_GOVERNORATE : String(m.committeeCenterId),
      committeeRoleId: s(m.committeeRoleId),
      occupationStatus: m.occupationStatus,
      jobTitle: s(m.jobTitle),
      employer: s(m.employer),
      university: s(m.university),
      faculty: s(m.faculty),
      academicYear: s(m.academicYear),
      graduationYear: s(m.graduationYear),
      qualification: s(m.qualification),
      educationLevel: s(m.educationLevel),
      joinDate: toIsoDate(m.joinDate),
      notes: s(m.notes),
      consentDate: m.consentDate ? toIsoDate(m.consentDate) : "",
      consentMethod: s(m.consentMethod),
      formType: m.formType,
      partyUnitId: s(m.partyUnitId),
      email: s(m.email),
      idIssueDate: iso(m.idIssueDate),
      idExpiryDate: iso(m.idExpiryDate),
      maritalStatus: s(m.maritalStatus),
      militaryStatus: s(m.militaryStatus),
      higherDegrees: s(m.higherDegrees),
      employerAddress: s(m.employerAddress),
      hasPreviousParty: yn(m.hasPreviousParty),
      prevPartyName: s(m.prevPartyName),
      prevPartyJoinDate: iso(m.prevPartyJoinDate),
      prevPartyPosition: s(m.prevPartyPosition),
      prevPartyEndDate: iso(m.prevPartyEndDate),
      wasParliamentMember: yn(m.wasParliamentMember),
      parliamentDistrict: s(m.parliamentDistrict),
      parliamentTerm: s(m.parliamentTerm),
      hasAwards: yn(m.hasAwards),
      awardBody: s(m.awardBody),
      awardDate: iso(m.awardDate),
      ...(canFee
        ? { feeAmount: m.feeAmount === null ? "" : Number(m.feeAmount).toFixed(2), feePaidDate: iso(m.feePaidDate), feeReceiptNumber: s(m.feeReceiptNumber) }
        : {}),
      attReceiptCopy: on(m.attReceiptCopy),
      attIdCopy: on(m.attIdCopy),
      attCouncilCardCopy: on(m.attCouncilCardCopy),
    },
    maskedNationalId: maskFromParts(m.birthDate, m.nationalIdLast4),
    hasConsent: !!m.consentDate,
    hasPhoto: !!m.photoPath,
    idCardImages: { front: !!m.idCardFrontPath, back: !!m.idCardBackPath },
    originalCenterId: m.centerId,
    fullName: m.fullName,
    gender: m.gender,
    syndicates,
    version: memberVersion(m, syndicates),
  };
}

export interface ActivityFilters {
  type?: ActivityType;
  year?: number;
}

/** Everything the member file page (§6) and the print view show, shaped for this user. */
export async function getMemberFile(user: SessionUser, id: string, af: ActivityFilters = {}) {
  await loadMemberInScope(user, id); // scope check first (404 / forbidden)
  const canPhone = hasPermission(user, "member.viewPhone");
  const canNotes = hasPermission(user, "member.viewNotes");
  const canLog = hasPermission(user, "member.viewChangeLog");
  const canIdCard = hasPermission(user, "member.viewIdCard");
  const canFee = hasPermission(user, "member.viewFee");

  const m = await db.member.findUniqueOrThrow({
    where: { id },
    include: {
      originGovernorate: { select: { name: true } },
      originDistrict: { select: { name: true, type: true } },
      center: { select: { name: true } },
      partyUnit: { select: { name: true } },
      position: { select: { name: true } },
      committee: { select: { name: true, centerLevelName: true } },
      committeeCenter: { select: { name: true } },
      committeeRole: { select: { name: true } },
      syndicates: { orderBy: { id: "asc" }, select: { institutionName: true, membershipNumber: true } },
      createdBy: { select: { fullName: true } },
      consentRecordedBy: { select: { fullName: true } },
    },
  });

  const activityWhere: Prisma.MemberActivityWhereInput = {
    memberId: id,
    activity: {
      ...(af.type ? { type: af.type } : {}),
      ...(af.year ? { date: { gte: new Date(Date.UTC(af.year, 0, 1)), lt: new Date(Date.UTC(af.year + 1, 0, 1)) } } : {}),
    },
  };
  const [activities, allActivities, moves, changeLog, corrections] = await Promise.all([
    db.memberActivity.findMany({
      where: activityWhere,
      orderBy: [{ activity: { date: "desc" } }, { id: "desc" }],
      take: 200,
      select: {
        participationRole: true,
        activity: { select: { id: true, title: true, type: true, date: true, place: true, centerId: true, cancelledAt: true } },
      },
    }),
    // Summary chips and filter options always use ALL of the member's activities.
    db.memberActivity.findMany({ where: { memberId: id }, select: { activity: { select: { type: true, date: true } } } }),
    db.memberCenterHistory.findMany({
      where: { memberId: id },
      orderBy: { movedAt: "desc" },
      select: {
        id: true,
        movedAt: true,
        reason: true,
        fromCenter: { select: { name: true } },
        toCenter: { select: { name: true } },
        fromPartyUnit: { select: { name: true } },
        toPartyUnit: { select: { name: true } },
        movedBy: { select: { fullName: true } },
      },
    }),
    canLog
      ? db.memberChangeLog.findMany({
          where: { memberId: id },
          orderBy: { changedAt: "desc" },
          take: 300,
          select: { id: true, changedAt: true, field: true, oldValue: true, newValue: true, changedBy: { select: { fullName: true } } },
        })
      : Promise.resolve(null),
    db.dataCorrectionRequest.findMany({
      where: { memberId: id },
      orderBy: { requestedAt: "desc" },
      select: {
        id: true,
        requestedAt: true,
        description: true,
        status: true,
        handledAt: true,
        handlingNote: true,
        requestedBy: { select: { fullName: true } },
        handledBy: { select: { fullName: true } },
      },
    }),
  ]);

  const today = todayInCairo();
  const dates = allActivities.map((a) => a.activity.date.getTime());
  return {
    id: m.id,
    fullName: m.fullName,
    partyCode: m.partyCode,
    hasPhoto: !!m.photoPath,
    maskedNationalId: maskFromParts(m.birthDate, m.nationalIdLast4),
    birthDate: m.birthDate,
    age: yearsBetween(m.birthDate, today),
    gender: m.gender,
    phone: canPhone ? m.phone : null,
    phone2: canPhone ? m.phone2 : null,
    // Personal origin (محل الإقامة)
    origin: {
      governorate: m.originGovernorate.name,
      /** "مركز أسيوط" etc., or the «أخرى» text */
      district: m.originDistrict ? originDistrictLabel({ type: m.originDistrict.type as OriginDistrictType, name: m.originDistrict.name }) : m.originDistrictOther,
      village: m.originVillage,
    },
    address: m.address,
    // Party affiliation: center null = أمانة المحافظة (pages show NO_CENTER_LABEL)
    centerId: m.centerId,
    center: m.center?.name ?? null,
    partyUnit: m.partyUnit?.name ?? null,
    position: m.position.name,
    // Secretariat: «أمانة الشباب — ديروط», and the role. The level's center is information only (any center).
    committee: m.committee ? secretariatLabel(m.committee, m.committeeCenter?.name ?? null) : null,
    committeeRole: m.committeeRole?.name ?? null,
    joinDate: m.joinDate,
    membershipYears: yearsBetween(m.joinDate, today),
    status: m.status,
    occupationStatus: m.occupationStatus,
    jobTitle: m.jobTitle,
    employer: m.employer,
    university: m.university,
    faculty: m.faculty,
    academicYear: m.academicYear,
    graduationYear: m.graduationYear,
    qualification: m.qualification,
    educationLevel: m.educationLevel,
    notes: canNotes ? m.notes : null,
    consentDate: m.consentDate,
    consentMethod: m.consentMethod,
    consentRecordedBy: m.consentRecordedBy?.fullName ?? null,
    // Official form (SPEC §5). Email follows the phone rule (contact data); ID card dates need member.viewIdCard;
    // the fee needs member.viewFee. Hidden values are null AND flagged, so the page can omit the rows.
    formType: m.formType,
    email: canPhone ? m.email : null,
    // images = which sides are stored; the file names never leave the server code
    idCard: canIdCard
      ? { issueDate: m.idIssueDate, expiryDate: m.idExpiryDate, images: { front: !!m.idCardFrontPath, back: !!m.idCardBackPath } }
      : null,
    maritalStatus: m.maritalStatus,
    militaryStatus: m.militaryStatus,
    higherDegrees: m.higherDegrees,
    employerAddress: m.employerAddress,
    previousParty: m.hasPreviousParty
      ? { name: m.prevPartyName, joinDate: m.prevPartyJoinDate, position: m.prevPartyPosition, endDate: m.prevPartyEndDate }
      : null,
    parliament: m.wasParliamentMember ? { district: m.parliamentDistrict, term: m.parliamentTerm } : null,
    award: m.hasAwards ? { body: m.awardBody, date: m.awardDate } : null,
    syndicates: m.syndicates,
    fee: canFee
      ? { amount: m.feeAmount === null ? null : Number(m.feeAmount), paidDate: m.feePaidDate, receiptNumber: m.feeReceiptNumber }
      : null,
    attachments: { attReceiptCopy: m.attReceiptCopy, attIdCopy: m.attIdCopy, attCouncilCardCopy: m.attCouncilCardCopy },
    createdAt: m.createdAt,
    createdBy: canLog ? (m.createdBy?.fullName ?? null) : null,
    // Every activity is listed; canOpen = its own page is inside this user's scope.
    activities: activities.map(({ activity: { centerId, cancelledAt, ...a }, participationRole }) => ({
      ...a,
      role: participationRole,
      cancelled: cancelledAt !== null,
      canOpen: canSeeActivity(user, centerId),
    })),
    activitySummary: {
      total: allActivities.length,
      conferences: allActivities.filter((a) => a.activity.type === "CONFERENCE").length,
      events: allActivities.filter((a) => a.activity.type === "EVENT").length,
      lastDate: dates.length ? new Date(Math.max(...dates)) : null,
      years: [...new Set(allActivities.map((a) => a.activity.date.getUTCFullYear()))].sort((a, b) => b - a),
    },
    moves: moves.map((mv) => ({ ...mv, reason: canNotes ? mv.reason : null })),
    changeLog,
    // Free text about the member («the right phone is 010…»): Read Only sees that a request exists and its status only.
    corrections: corrections.map((c) => ({ ...c, description: canNotes ? c.description : null, handlingNote: canNotes ? c.handlingNote : null })),
    openCorrection: corrections.some((c) => c.status === "OPEN"),
  };
}
export type MemberFile = Awaited<ReturnType<typeof getMemberFile>>;
