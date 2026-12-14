-- Phase 12 B: key check. One row per encryption key with a known value encrypted (or HMAC-hashed) with it, never the key.
-- Rows are written by setup:production (production) or the seed (development), not by this migration: it doesn't know the keys.

-- CreateTable
CREATE TABLE "KeyCheck" (
    "name" VARCHAR(40) NOT NULL,
    "value" VARCHAR(200) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KeyCheck_pkey" PRIMARY KEY ("name"),
    CONSTRAINT "KeyCheck_name_check" CHECK ("name" IN ('NATIONAL_ID_KEY', 'NATIONAL_ID_HMAC_KEY', 'ID_CARD_IMAGE_KEY'))
);
