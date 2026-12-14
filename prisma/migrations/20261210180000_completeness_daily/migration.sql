-- Data completeness per day and party center (SPEC §9): two counts, never a person. centerId 0 = أمانة المحافظة.
CREATE TABLE "CompletenessDaily" (
    "day" DATE NOT NULL,
    "centerId" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "complete" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompletenessDaily_pkey" PRIMARY KEY ("day","centerId")
);
