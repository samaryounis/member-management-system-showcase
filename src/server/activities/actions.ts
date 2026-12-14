"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { activitySchema, addAttendeeSchema, attendeeRoleSchema, bulkConfirmSchema, bulkPreviewSchema, recordIdSchema, removeAttendeeSchema } from "@/lib/validation/activity";
import { runAction } from "../action-helpers";
import type { ActionResult } from "../result";
import {
  addAttendee,
  confirmBulkAttendees,
  createActivity,
  deleteActivity,
  previewBulkAttendees,
  removeAttendee,
  setActivityCancelled,
  setAttendeeRole,
  updateActivity,
  type BulkPreview,
} from "./service";

/** Activity pages and every member file (attendance shows there at once — plan Phase 8). */
function refresh() {
  revalidatePath("/activities", "layout");
  revalidatePath("/members/[id]", "page");
}

export async function createActivityAction(input: unknown): Promise<ActionResult<string>> {
  return runAction("activity.manage", async (user) => {
    const id = await createActivity(user, activitySchema.parse(input));
    refresh();
    return id;
  }, "تمت إضافة الفعالية");
}

export async function updateActivityAction(id: string, input: unknown): Promise<ActionResult<string>> {
  return runAction("activity.manage", async (user) => {
    const activityId = recordIdSchema.parse(id);
    await updateActivity(user, activityId, activitySchema.parse(input));
    refresh();
    return activityId;
  }, "تم حفظ التعديلات");
}

export async function setActivityCancelledAction(id: string, cancelled: boolean): Promise<ActionResult> {
  return runAction("activity.manage", async (user) => {
    await setActivityCancelled(user, recordIdSchema.parse(id), z.boolean().parse(cancelled));
    refresh();
  }, cancelled ? "تم إلغاء الفعالية" : "تمت إعادة تفعيل الفعالية");
}

export async function deleteActivityAction(id: string): Promise<ActionResult> {
  return runAction("activity.manage", async (user) => {
    await deleteActivity(user, recordIdSchema.parse(id));
    revalidatePath("/activities", "page"); // not the deleted activity's own page, still open until the browser leaves it
  }, "تم حذف الفعالية");
}

export async function setAttendeeRoleAction(input: unknown): Promise<ActionResult> {
  return runAction("attendance.manage", async (user) => {
    const v = attendeeRoleSchema.parse(input);
    await setAttendeeRole(user, v.activityId, v.memberId, v.role);
    refresh();
  }, "تم تغيير الدور");
}

export async function addAttendeeAction(input: unknown): Promise<ActionResult> {
  return runAction("attendance.manage", async (user) => {
    const v = addAttendeeSchema.parse(input);
    await addAttendee(user, v.activityId, v.memberId, v.role);
    refresh();
  }, "تم تسجيل الحضور");
}

export async function removeAttendeeAction(input: unknown): Promise<ActionResult> {
  return runAction("attendance.manage", async (user) => {
    const v = removeAttendeeSchema.parse(input);
    await removeAttendee(user, v.activityId, v.memberId);
    refresh();
  }, "تم حذف الحضور");
}

export async function previewBulkAttendeesAction(input: unknown): Promise<ActionResult<BulkPreview>> {
  return runAction("attendance.manage", async (user) => {
    const v = bulkPreviewSchema.parse(input);
    return previewBulkAttendees(user, v.activityId, v.text);
  });
}

export async function confirmBulkAttendeesAction(input: unknown): Promise<ActionResult<{ created: number; skipped: number }>> {
  return runAction("attendance.manage", async (user) => {
    const v = bulkConfirmSchema.parse(input);
    const r = await confirmBulkAttendees(user, v.activityId, v.text, v.role);
    refresh();
    return r;
  });
}
