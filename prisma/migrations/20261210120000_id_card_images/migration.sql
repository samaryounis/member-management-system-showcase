-- National ID card images (SPEC §5, §13): random names of the ENCRYPTED files, both optional.
ALTER TABLE "Member" ADD COLUMN "idCardFrontPath" TEXT,
ADD COLUMN "idCardBackPath" TEXT;
