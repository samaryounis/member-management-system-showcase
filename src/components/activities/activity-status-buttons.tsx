"use client";

import { useRouter } from "next/navigation";
import { Ban, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import { deleteActivityAction, setActivityCancelledAction } from "@/server/activities/actions";

/** Cancel / restore, and delete while nobody is registered (SPEC §8). */
export function ActivityStatusButtons({ id, cancelled, canDelete }: { id: string; cancelled: boolean; canDelete: boolean }) {
  const router = useRouter();
  async function setCancelled(value: boolean) {
    const r = await setActivityCancelledAction(id, value);
    if (r.ok) toast.success(r.message ?? "تم");
    else toast.error(r.error);
    router.refresh();
  }
  return (
    <>
      {cancelled ? (
        <ConfirmDialog
          trigger={
            <Button variant="outline" size="sm">
              <RotateCcw className="h-4 w-4" aria-hidden />
              إعادة تفعيل
            </Button>
          }
          title="إعادة تفعيل الفعالية"
          description="ستُزال علامة «ملغاة» ويمكن تسجيل الحضور من جديد."
          confirmLabel="إعادة تفعيل"
          dismissLabel="رجوع"
          onConfirm={() => setCancelled(false)}
        />
      ) : (
        <ConfirmDialog
          trigger={
            <Button variant="outline" size="sm">
              <Ban className="h-4 w-4" aria-hidden />
              إلغاء الفعالية
            </Button>
          }
          title="إلغاء الفعالية"
          description="ستبقى الفعالية وحضورها المسجل في السجل بعلامة «ملغاة»، ولن يمكن تسجيل حضور جديد."
          confirmLabel="نعم، إلغاء الفعالية"
          dismissLabel="رجوع"
          destructive
          onConfirm={() => setCancelled(true)}
        />
      )}
      {canDelete && (
        <ConfirmDialog
          trigger={
            <Button variant="destructive" size="sm">
              <Trash2 className="h-4 w-4" aria-hidden />
              حذف الفعالية
            </Button>
          }
          title="حذف الفعالية"
          description="لا يوجد حضور مسجل. ستُحذف الفعالية نهائيًا ولا يمكن استرجاعها."
          confirmLabel="حذف نهائي"
          dismissLabel="رجوع"
          destructive
          onConfirm={async () => {
            const r = await deleteActivityAction(id);
            if (!r.ok) {
              toast.error(r.error);
              return router.refresh();
            }
            toast.success(r.message ?? "تم");
            router.push("/activities");
          }}
        />
      )}
    </>
  );
}
