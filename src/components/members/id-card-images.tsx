"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ID_CARD_SIDE_LABELS, ID_CARD_SIDES, type IdCardSide } from "@/lib/member-labels";
import { deleteIdCardImageAction } from "@/server/members/actions";

/** One stored side, loaded from the audited route. `token` makes each opening a new request (and a new audit row). */
function Side({ memberId, side, token }: { memberId: string; side: IdCardSide; token: number }) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const label = ID_CARD_SIDE_LABELS[side];
  return (
    <figure className="space-y-2" data-id-card-side={side}>
      <figcaption className="flex items-center justify-between text-sm font-medium">
        {label}
        <ConfirmDialog
          trigger={
            <Button type="button" variant="destructive" size="sm">
              <Trash2 className="h-4 w-4" aria-hidden />
              حذف ال{label}
            </Button>
          }
          title={`حذف صورة البطاقة — ${label}`}
          description="ستُحذف الصورة نهائيًا من الخادم ولا يمكن استرجاعها. يُسجل الحذف في سجل العمليات."
          confirmLabel="حذف نهائي"
          destructive
          onConfirm={async () => {
            const r = await deleteIdCardImageAction(memberId, side);
            if (r.ok) toast.success(r.message ?? "تم");
            else toast.error(r.error);
            router.refresh();
          }}
        />
      </figcaption>
      {failed ? (
        <p className="rounded-lg border p-6 text-center text-sm text-destructive">تعذر عرض الصورة.</p>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/id-cards/${memberId}/${side}?t=${token}`}
          alt={`صورة البطاقة — ${label}`}
          className="max-h-[60vh] w-full rounded-lg border object-contain"
          onError={() => setFailed(true)}
        />
      )}
    </figure>
  );
}

/** "صورة البطاقة: وش ✓ / ضهر ✓" and, for allowed roles, the view dialog (never printed). */
export function IdCardImages({ memberId, images, canView }: { memberId: string; images: Record<IdCardSide, boolean>; canView: boolean }) {
  const [token, setToken] = useState(0);
  const stored = ID_CARD_SIDES.filter((s) => images[s]);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span data-id-card-status>{ID_CARD_SIDES.map((s) => `${ID_CARD_SIDE_LABELS[s]} ${images[s] ? "✓" : "✗"}`).join(" / ")}</span>
      {canView && stored.length > 0 && (
        <Dialog onOpenChange={(open) => open && setToken(Date.now())}>
          <DialogTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2">
              <Eye className="h-3.5 w-3.5" aria-hidden />
              عرض
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl print:hidden">
            <DialogHeader>
              <DialogTitle>صورة البطاقة</DialogTitle>
              <DialogDescription>يُسجل كل عرض في سجل العمليات باسمك.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              {token > 0 && stored.map((s) => <Side key={s} memberId={memberId} side={s} token={token} />)}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </span>
  );
}
