"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { NativeSelect } from "@/components/common/form-field";
import { PARTICIPATION_LABELS } from "@/lib/member-labels";
import { PARTICIPATION_ROLES, type ParticipationRoleCode } from "@/lib/validation/activity";
import { setAttendeeRoleAction } from "@/server/activities/actions";

/** Role of one attendee, changed in place: saved as soon as another role is picked; goes back if the save fails. */
export function AttendeeRoleSelect({ activityId, memberId, name, role }: { activityId: string; memberId: string; name: string; role: ParticipationRoleCode }) {
  const router = useRouter();
  const [picked, setPicked] = useState<ParticipationRoleCode | null>(null);
  const [pending, start] = useTransition();
  return (
    <NativeSelect
      aria-label={`دور ${name}`}
      className="h-8 w-24 py-0"
      value={picked ?? role}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value as ParticipationRoleCode;
        setPicked(next);
        start(async () => {
          const r = await setAttendeeRoleAction({ activityId, memberId, role: next });
          if (r.ok) toast.success(r.message ?? "تم");
          else toast.error(r.error);
          start(() => {
            router.refresh();
            setPicked(null); // show what the server has
          });
        });
      }}
    >
      {PARTICIPATION_ROLES.map((r) => (
        <option key={r} value={r}>
          {PARTICIPATION_LABELS[r]}
        </option>
      ))}
    </NativeSelect>
  );
}
