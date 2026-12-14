import type { Metadata } from "next";
import { ActivityForm } from "@/components/activities/activity-form";
import { toIsoDate } from "@/lib/dates";
import { maxActivityDate } from "@/lib/validation/activity";
import { activityCenterOptions } from "@/server/activities/queries";
import { loadEditableActivity } from "@/server/activities/service";
import { requirePermission } from "@/server/auth";
import { withRecordAccess } from "@/server/page-access";

export const metadata: Metadata = { title: "تعديل فعالية" };

export default async function EditActivityPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("activity.manage");
  const a = await withRecordAccess(loadEditableActivity(user, (await params).id));
  const options = await activityCenterOptions(user);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-primary">تعديل فعالية</h1>
      <ActivityForm
        id={a.id}
        initial={{
          title: a.title,
          type: a.type,
          date: toIsoDate(a.date),
          center: a.centerId === null ? "none" : String(a.centerId),
          place: a.place ?? "",
          description: a.description ?? "",
        }}
        {...options}
        maxDate={maxActivityDate()}
      />
    </div>
  );
}
