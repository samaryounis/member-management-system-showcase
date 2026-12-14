"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FilePenLine } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createCorrectionAction, handleCorrectionAction } from "@/server/corrections/actions";

/** Record a data correction request for a member (SPEC §6B). */
export function CorrectionRequestDialog({ memberId }: { memberId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  return (
    <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <FilePenLine className="h-4 w-4" aria-hidden />
          تسجيل طلب تصحيح
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>تسجيل طلب تصحيح بيانات</DialogTitle>
          <DialogDescription>اكتب ما طلب العضو تصحيحه. التصحيح نفسه يتم من صفحة تعديل العضو بعد مراجعة الطلب.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await createCorrectionAction(memberId, text);
              if (r.ok) {
                toast.success(r.message ?? "تم");
                setText("");
                setOpen(false);
                router.refresh();
              } else toast.error(r.error);
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="correction-text">وصف التصحيح المطلوب</Label>
            <Textarea id="correction-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={5} autoFocus />
            <p className="text-xs text-muted-foreground">{text.length.toLocaleString("ar-EG")} / ١٠٠٠</p>
          </div>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button type="submit" disabled={pending || text.trim().length < 5}>
              {pending ? "جارٍ الحفظ..." : "تسجيل الطلب"}
            </Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              إلغاء
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Mark an OPEN request done or rejected, with an optional note. */
export function HandleCorrectionDialog({ requestId, partyCode }: { requestId: string; partyCode: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  function decide(status: "DONE" | "REJECTED") {
    start(async () => {
      const r = await handleCorrectionAction({ id: requestId, status, note });
      if (r.ok) {
        toast.success(r.message ?? "تم");
        setOpen(false);
        router.refresh();
      } else toast.error(r.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          معالجة
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>معالجة طلب التصحيح{partyCode ? ` — كود ${partyCode}` : ""}</DialogTitle>
          <DialogDescription>
            نفّذ التصحيح أولًا من صفحة تعديل العضو، ثم سجّل «تم التنفيذ». لا يمكن إعادة فتح الطلب بعد القرار.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="handling-note">ملاحظة (اختياري)</Label>
          <Textarea id="handling-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} />
        </div>
        <DialogFooter className="gap-2 sm:justify-start">
          <Button disabled={pending} onClick={() => decide("DONE")}>
            تم التنفيذ
          </Button>
          <Button variant="destructive" disabled={pending} onClick={() => decide("REJECTED")}>
            رفض الطلب
          </Button>
          <Button variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
            إلغاء
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
