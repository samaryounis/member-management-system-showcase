"use client";

import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import { removeAttendeeAction } from "@/server/activities/actions";

export function RemoveAttendeeButton({ activityId, memberId, name }: { activityId: string; memberId: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={`حذف حضور ${name}`}>
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      }
      title="حذف الحضور"
      description={`سيُحذف «${name}» من حضور هذه الفعالية، وتختفي الفعالية من ملفه. بيانات العضو نفسها لا تتغير.`}
      confirmLabel="حذف الحضور"
      destructive
      onConfirm={async () => {
        const r = await removeAttendeeAction({ activityId, memberId });
        if (!r.ok) return void toast.error(r.error);
        toast.success(r.message ?? "تم");
        router.refresh();
      }}
    />
  );
}
