-- Secretariats (الأمانات النوعية): a member has none, or one secretariat with a level and a role.
-- Level: committeeCenterId NULL = the governorate, otherwise any center (information only; scope stays on centerId).
-- Hand-edited: starting roles, backfill of existing links, CHECK constraint at the end.

-- DropIndex
DROP INDEX "Member_committeeId_idx";

-- AlterTable: the name at center level when it differs (أمانة المحافظة → أمانة المركز)
ALTER TABLE "Committee" ADD COLUMN     "centerLevelName" VARCHAR(60);

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "committeeCenterId" INTEGER,
ADD COLUMN     "committeeRoleId" INTEGER;

-- CreateTable
CREATE TABLE "CommitteeRole" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommitteeRole_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CommitteeRole_name_key" ON "CommitteeRole"("name");

-- CreateIndex
CREATE INDEX "Member_committeeId_committeeCenterId_idx" ON "Member"("committeeId", "committeeCenterId");

-- CreateIndex
CREATE INDEX "Member_committeeCenterId_idx" ON "Member"("committeeCenterId");

-- CreateIndex
CREATE INDEX "Member_committeeRoleId_idx" ON "Member"("committeeRoleId");

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_committeeCenterId_fkey" FOREIGN KEY ("committeeCenterId") REFERENCES "Center"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_committeeRoleId_fkey" FOREIGN KEY ("committeeRoleId") REFERENCES "CommitteeRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The starting roles (editable in settings afterwards). Every database gets them, so the backfill below always has a role.
INSERT INTO "CommitteeRole" ("name", "sortOrder", "updatedAt") VALUES
  ('أمين أمانة', 1, CURRENT_TIMESTAMP),
  ('أمين مساعد', 2, CURRENT_TIMESTAMP),
  ('عضو هيئة مكتب', 3, CURRENT_TIMESTAMP),
  ('عضو', 4, CURRENT_TIMESTAMP);

-- Members already linked to a secretariat: role «عضو», at the level of their own party center (what the link meant before).
UPDATE "Member"
SET "committeeRoleId" = (SELECT "id" FROM "CommitteeRole" WHERE "name" = 'عضو'),
    "committeeCenterId" = "centerId"
WHERE "committeeId" IS NOT NULL;

-- Hand-written constraint (Prisma cannot express CHECK constraints; it leaves them alone in later migrations).
-- No secretariat: no level and no role. A secretariat: a role (the level may be NULL = the governorate).
ALTER TABLE "Member" ADD CONSTRAINT "Member_committee_chk" CHECK (
  ("committeeId" IS NULL AND "committeeCenterId" IS NULL AND "committeeRoleId" IS NULL)
  OR ("committeeId" IS NOT NULL AND "committeeRoleId" IS NOT NULL)
);
