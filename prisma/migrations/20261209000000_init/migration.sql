-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SUPER_ADMIN', 'ORG_ADMIN', 'DATA_ENTRY', 'READ_ONLY');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE');

-- CreateEnum
CREATE TYPE "OccupationStatus" AS ENUM ('EMPLOYED', 'STUDENT', 'GRADUATE', 'NOT_WORKING', 'RETIRED');

-- CreateEnum
CREATE TYPE "EducationLevel" AS ENUM ('NONE', 'INTERMEDIATE', 'ABOVE_INTERMEDIATE', 'HIGHER', 'POSTGRADUATE');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ActivityType" AS ENUM ('CONFERENCE', 'EVENT', 'MEETING', 'TRAINING', 'SEMINAR', 'CAMPAIGN', 'OTHER');

-- CreateEnum
CREATE TYPE "ParticipationRole" AS ENUM ('ATTENDEE', 'SPEAKER', 'ORGANIZER');

-- CreateEnum
CREATE TYPE "ConsentMethod" AS ENUM ('PAPER_FORM', 'OTHER');

-- CreateEnum
CREATE TYPE "CorrectionStatus" AS ENUM ('OPEN', 'DONE', 'REJECTED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "canExport" BOOLEAN NOT NULL DEFAULT false,
    "allCenters" BOOLEAN NOT NULL DEFAULT false,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserCenter" (
    "userId" TEXT NOT NULL,
    "centerId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserCenter_pkey" PRIMARY KEY ("userId","centerId")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Center" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Center_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Village" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "nameNormalized" TEXT NOT NULL,
    "centerId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Village_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartyPosition" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartyPosition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Committee" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Committee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "partyCode" VARCHAR(20) NOT NULL,
    "fullName" TEXT NOT NULL,
    "nameNormalized" TEXT NOT NULL,
    "nationalIdEncrypted" TEXT NOT NULL,
    "nationalIdHash" TEXT NOT NULL,
    "nationalIdLast4" CHAR(4) NOT NULL,
    "birthDate" DATE NOT NULL,
    "gender" "Gender" NOT NULL,
    "phone" VARCHAR(11) NOT NULL,
    "phone2" VARCHAR(11),
    "centerId" INTEGER NOT NULL,
    "villageId" INTEGER,
    "address" VARCHAR(200),
    "positionId" INTEGER NOT NULL,
    "committeeId" INTEGER,
    "occupationStatus" "OccupationStatus" NOT NULL,
    "jobTitle" VARCHAR(120),
    "employer" VARCHAR(120),
    "university" VARCHAR(120),
    "faculty" VARCHAR(120),
    "academicYear" SMALLINT,
    "graduationYear" SMALLINT,
    "qualification" VARCHAR(120),
    "educationLevel" "EducationLevel",
    "joinDate" DATE NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "photoPath" TEXT,
    "notes" VARCHAR(500),
    "consentDate" DATE,
    "consentMethod" "ConsentMethod",
    "consentRecordedById" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberCenterHistory" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "fromCenterId" INTEGER NOT NULL,
    "toCenterId" INTEGER NOT NULL,
    "fromVillageId" INTEGER,
    "toVillageId" INTEGER,
    "movedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "movedById" TEXT NOT NULL,
    "reason" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberCenterHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberChangeLog" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "field" VARCHAR(40) NOT NULL,
    "oldValue" VARCHAR(300),
    "newValue" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberChangeLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataCorrectionRequest" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestedById" TEXT NOT NULL,
    "description" VARCHAR(1000) NOT NULL,
    "status" "CorrectionStatus" NOT NULL DEFAULT 'OPEN',
    "handledById" TEXT,
    "handledAt" TIMESTAMP(3),
    "handlingNote" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataCorrectionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Activity" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "type" "ActivityType" NOT NULL,
    "date" DATE NOT NULL,
    "centerId" INTEGER,
    "place" VARCHAR(200),
    "description" VARCHAR(2000),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberActivity" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "participationRole" "ParticipationRole" NOT NULL DEFAULT 'ATTENDEE',
    "addedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "actorId" TEXT,
    "action" VARCHAR(64) NOT NULL,
    "entityType" VARCHAR(32) NOT NULL,
    "entityId" TEXT,
    "summary" VARCHAR(300) NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE INDEX "UserCenter_centerId_idx" ON "UserCenter"("centerId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Center_name_key" ON "Center"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Village_centerId_nameNormalized_key" ON "Village"("centerId", "nameNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "PartyPosition_name_key" ON "PartyPosition"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Committee_name_key" ON "Committee"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Member_partyCode_key" ON "Member"("partyCode");

-- CreateIndex
CREATE UNIQUE INDEX "Member_nationalIdHash_key" ON "Member"("nationalIdHash");

-- CreateIndex
CREATE INDEX "Member_nameNormalized_idx" ON "Member" USING GIN ("nameNormalized" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Member_partyCode_idx" ON "Member" USING GIN ("partyCode" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Member_phone_idx" ON "Member"("phone");

-- CreateIndex
CREATE INDEX "Member_centerId_nameNormalized_idx" ON "Member"("centerId", "nameNormalized");

-- CreateIndex
CREATE INDEX "Member_villageId_idx" ON "Member"("villageId");

-- CreateIndex
CREATE INDEX "Member_positionId_idx" ON "Member"("positionId");

-- CreateIndex
CREATE INDEX "Member_committeeId_idx" ON "Member"("committeeId");

-- CreateIndex
CREATE INDEX "Member_status_idx" ON "Member"("status");

-- CreateIndex
CREATE INDEX "Member_joinDate_idx" ON "Member"("joinDate");

-- CreateIndex
CREATE INDEX "Member_occupationStatus_idx" ON "Member"("occupationStatus");

-- CreateIndex
CREATE INDEX "Member_consentDate_idx" ON "Member"("consentDate");

-- CreateIndex
CREATE INDEX "MemberCenterHistory_memberId_movedAt_idx" ON "MemberCenterHistory"("memberId", "movedAt");

-- CreateIndex
CREATE INDEX "MemberChangeLog_memberId_changedAt_idx" ON "MemberChangeLog"("memberId", "changedAt");

-- CreateIndex
CREATE INDEX "DataCorrectionRequest_status_requestedAt_idx" ON "DataCorrectionRequest"("status", "requestedAt");

-- CreateIndex
CREATE INDEX "DataCorrectionRequest_memberId_idx" ON "DataCorrectionRequest"("memberId");

-- CreateIndex
CREATE INDEX "Activity_date_idx" ON "Activity"("date");

-- CreateIndex
CREATE INDEX "Activity_type_idx" ON "Activity"("type");

-- CreateIndex
CREATE INDEX "Activity_centerId_idx" ON "Activity"("centerId");

-- CreateIndex
CREATE INDEX "MemberActivity_activityId_idx" ON "MemberActivity"("activityId");

-- CreateIndex
CREATE INDEX "MemberActivity_memberId_idx" ON "MemberActivity"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberActivity_memberId_activityId_key" ON "MemberActivity"("memberId", "activityId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_action_idx" ON "AuditLog"("action");

-- AddForeignKey
ALTER TABLE "UserCenter" ADD CONSTRAINT "UserCenter_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserCenter" ADD CONSTRAINT "UserCenter_centerId_fkey" FOREIGN KEY ("centerId") REFERENCES "Center"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Village" ADD CONSTRAINT "Village_centerId_fkey" FOREIGN KEY ("centerId") REFERENCES "Center"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_centerId_fkey" FOREIGN KEY ("centerId") REFERENCES "Center"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_villageId_fkey" FOREIGN KEY ("villageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "PartyPosition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_committeeId_fkey" FOREIGN KEY ("committeeId") REFERENCES "Committee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_consentRecordedById_fkey" FOREIGN KEY ("consentRecordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberCenterHistory" ADD CONSTRAINT "MemberCenterHistory_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberCenterHistory" ADD CONSTRAINT "MemberCenterHistory_fromCenterId_fkey" FOREIGN KEY ("fromCenterId") REFERENCES "Center"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberCenterHistory" ADD CONSTRAINT "MemberCenterHistory_toCenterId_fkey" FOREIGN KEY ("toCenterId") REFERENCES "Center"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberCenterHistory" ADD CONSTRAINT "MemberCenterHistory_fromVillageId_fkey" FOREIGN KEY ("fromVillageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberCenterHistory" ADD CONSTRAINT "MemberCenterHistory_toVillageId_fkey" FOREIGN KEY ("toVillageId") REFERENCES "Village"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberCenterHistory" ADD CONSTRAINT "MemberCenterHistory_movedById_fkey" FOREIGN KEY ("movedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberChangeLog" ADD CONSTRAINT "MemberChangeLog_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberChangeLog" ADD CONSTRAINT "MemberChangeLog_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataCorrectionRequest" ADD CONSTRAINT "DataCorrectionRequest_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataCorrectionRequest" ADD CONSTRAINT "DataCorrectionRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataCorrectionRequest" ADD CONSTRAINT "DataCorrectionRequest_handledById_fkey" FOREIGN KEY ("handledById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_centerId_fkey" FOREIGN KEY ("centerId") REFERENCES "Center"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberActivity" ADD CONSTRAINT "MemberActivity_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberActivity" ADD CONSTRAINT "MemberActivity_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberActivity" ADD CONSTRAINT "MemberActivity_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written constraints (Prisma cannot express CHECK constraints; it leaves them alone in later migrations).
-- ---------------------------------------------------------------------------

-- SPEC §5: consent fields are all set or all empty.
ALTER TABLE "Member" ADD CONSTRAINT "Member_consent_all_or_none_chk" CHECK (
  ("consentDate" IS NULL AND "consentMethod" IS NULL AND "consentRecordedById" IS NULL)
  OR ("consentDate" IS NOT NULL AND "consentMethod" IS NOT NULL AND "consentRecordedById" IS NOT NULL)
);

-- SPEC §5: academic year is 1-7 when set.
ALTER TABLE "Member" ADD CONSTRAINT "Member_academicYear_chk" CHECK ("academicYear" IS NULL OR "academicYear" BETWEEN 1 AND 7);

-- SPEC §6A: a move row must actually move something.
ALTER TABLE "MemberCenterHistory" ADD CONSTRAINT "MemberCenterHistory_moves_chk" CHECK (
  "fromCenterId" <> "toCenterId" OR "fromVillageId" IS DISTINCT FROM "toVillageId"
);

-- SPEC §6A: sensitive change-log rows carry no values; a value-less row is allowed for any field,
-- the allow-list itself is enforced in code (src/lib/member-history.ts).

-- SPEC §6B: an OPEN request has no handler; a handled request has both handler and time.
ALTER TABLE "DataCorrectionRequest" ADD CONSTRAINT "DataCorrectionRequest_handled_chk" CHECK (
  ("status" = 'OPEN' AND "handledById" IS NULL AND "handledAt" IS NULL)
  OR ("status" <> 'OPEN' AND "handledById" IS NOT NULL AND "handledAt" IS NOT NULL)
);
