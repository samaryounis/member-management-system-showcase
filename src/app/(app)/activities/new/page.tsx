import type { Metadata } from "next";
import { ActivityForm } from "@/components/activities/activity-form";
import { maxActivityDate } from "@/lib/validation/activity";
import { activityCenterOptions } from "@/server/activities/queries";
import { requirePermission } from "@/server/auth";

export const metadata: Metadata = { title: "إضافة فعالية" };

export default async function NewActivityPage() {
  const user = await requirePermission("activity.manage");
  const options = await activityCenterOptions(user);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-primary">إضافة فعالية</h1>
      <ActivityForm initial={{ title: "", type: "", date: "", center: "", place: "", description: "" }} {...options} maxDate={maxActivityDate()} />
    </div>
  );
}
