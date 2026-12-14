-- Official membership form (استمارة عضوية) — SPEC §5. Hand-edited: formType backfill + CHECK constraints at the end.
-- CreateEnum
CREATE TYPE "FormType" AS ENUM ('FIRST_TIME', 'RENEWAL');

-- CreateEnum
CREATE TYPE "MaritalStatus" AS ENUM ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED');

-- CreateEnum
CREATE TYPE "MilitaryStatus" AS ENUM ('IN_SERVICE', 'COMPLETED', 'EXEMPT', 'POSTPONED');

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "attCouncilCardCopy" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "attIdCopy" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "attReceiptCopy" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "awardBody" VARCHAR(200),
ADD COLUMN     "awardDate" DATE,
ADD COLUMN     "email" VARCHAR(120),
ADD COLUMN     "employerAddress" VARCHAR(200),
ADD COLUMN     "feeAmount" DECIMAL(10,2),
ADD COLUMN     "feePaidDate" DATE,
ADD COLUMN     "feeReceiptNumber" VARCHAR(40),
ADD COLUMN     "formType" "FormType" NOT NULL DEFAULT 'FIRST_TIME',
ADD COLUMN     "hasAwards" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "hasPreviousParty" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "higherDegrees" VARCHAR(500),
ADD COLUMN     "idExpiryDate" DATE,
ADD COLUMN     "idIssueDate" DATE,
ADD COLUMN     "maritalStatus" "MaritalStatus",
ADD COLUMN     "militaryStatus" "MilitaryStatus",
ADD COLUMN     "parliamentDistrict" VARCHAR(120),
ADD COLUMN     "parliamentTerm" VARCHAR(60),
ADD COLUMN     "partyUnitId" INTEGER,
ADD COLUMN     "prevPartyEndDate" DATE,
ADD COLUMN     "prevPartyJoinDate" DATE,
ADD COLUMN     "prevPartyName" VARCHAR(120),
ADD COLUMN     "prevPartyPosition" VARCHAR(120),
ADD COLUMN     "wasParliamentMember" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "PartyUnit" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "nameNormalized" TEXT NOT NULL,
    "centerId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartyUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberSyndicate" (
    "id" SERIAL NOT NULL,
    "memberId" TEXT NOT NULL,
    "institutionName" VARCHAR(120) NOT NULL,
    "membershipNumber" VARCHAR(40),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberSyndicate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartyUnit_centerId_nameNormalized_key" ON "PartyUnit"("centerId", "nameNormalized");

-- CreateIndex
CREATE INDEX "MemberSyndicate_memberId_idx" ON "MemberSyndicate"("memberId");

-- CreateIndex
CREATE INDEX "Member_partyUnitId_idx" ON "Member"("partyUnitId");

-- AddForeignKey
ALTER TABLE "PartyUnit" ADD CONSTRAINT "PartyUnit_centerId_fkey" FOREIGN KEY ("centerId") REFERENCES "Center"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_partyUnitId_fkey" FOREIGN KEY ("partyUnitId") REFERENCES "PartyUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberSyndicate" ADD CONSTRAINT "MemberSyndicate_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing members were registered with a first-time form; new rows must state the form type explicitly.
ALTER TABLE "Member" ALTER COLUMN "formType" DROP DEFAULT;

-- Hand-written constraints (Prisma cannot express CHECK constraints; it leaves them alone in later migrations).
ALTER TABLE "Member" ADD CONSTRAINT "Member_idCardDates_chk" CHECK (
  "idIssueDate" IS NULL OR "idExpiryDate" IS NULL OR "idExpiryDate" > "idIssueDate"
);
ALTER TABLE "Member" ADD CONSTRAINT "Member_military_males_only_chk" CHECK (
  "militaryStatus" IS NULL OR "gender" = 'MALE'
);
ALTER TABLE "Member" ADD CONSTRAINT "Member_previousParty_chk" CHECK (
  "hasPreviousParty" OR (
    "prevPartyName" IS NULL AND "prevPartyJoinDate" IS NULL AND "prevPartyPosition" IS NULL AND "prevPartyEndDate" IS NULL
  )
);
ALTER TABLE "Member" ADD CONSTRAINT "Member_previousParty_dates_chk" CHECK (
  "prevPartyJoinDate" IS NULL OR "prevPartyEndDate" IS NULL OR "prevPartyEndDate" >= "prevPartyJoinDate"
);
ALTER TABLE "Member" ADD CONSTRAINT "Member_parliament_chk" CHECK (
  "wasParliamentMember" OR ("parliamentDistrict" IS NULL AND "parliamentTerm" IS NULL)
);
ALTER TABLE "Member" ADD CONSTRAINT "Member_awards_chk" CHECK (
  "hasAwards" OR ("awardBody" IS NULL AND "awardDate" IS NULL)
);
ALTER TABLE "Member" ADD CONSTRAINT "Member_feeAmount_chk" CHECK ("feeAmount" IS NULL OR "feeAmount" >= 0);
