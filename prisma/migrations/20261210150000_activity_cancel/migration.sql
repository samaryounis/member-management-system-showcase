-- Cancelled activities stay in history (SPEC §8). NULL = not cancelled.
ALTER TABLE "Activity" ADD COLUMN "cancelledAt" TIMESTAMP(3);

-- An activity with attendance can't be deleted: the database refuses too (it used to delete the attendance with it).
ALTER TABLE "MemberActivity" DROP CONSTRAINT "MemberActivity_activityId_fkey";
ALTER TABLE "MemberActivity" ADD CONSTRAINT "MemberActivity_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
