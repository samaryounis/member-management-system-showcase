"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { toast } from "sonner";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { PARTY_CODE_EXAMPLE, PARTY_CODE_HINT } from "@/lib/constants";
import { formatNumber } from "@/lib/format";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import type { ParticipationRoleCode } from "@/lib/validation/activity";
import { confirmBulkAttendeesAction, previewBulkAttendeesAction } from "@/server/activities/actions";
import type { BulkPreview } from "@/server/activities/service";
import { RoleSelect } from "./role-select";

function CodeList({ title, codes, kind }: { title: string; codes: string[]; kind: string }) {
  if (codes.length === 0) return null;
  return (
    <div className="space-y-1 text-sm" data-bulk={kind}>
      <p className="font-medium">
        {title} ({formatNumber(codes.length)})
      </p>
      <p dir="ltr" className="max-h-20 overflow-y-auto break-words rounded border bg-muted/50 p-2 text-end font-mono text-xs">
        {codes.join("  ")}
      </p>
    </div>
  );
}

/** Paste party codes → preview (found / already / not found / invalid) → confirm (SPEC §8). */
export function BulkAttendeesDialog({ activityId }: { activityId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [role, setRole] = useState<ParticipationRoleCode>("ATTENDEE");
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [pending, start] = useTransition();

  function onPreview() {
    start(async () => {
      const r = await previewBulkAttendeesAction({ activityId, text });
      if (r.ok) setPreview(r.data);
      else toast.error(r.error);
    });
  }
  function onConfirm() {
    start(async () => {
      const r = await confirmBulkAttendeesAction({ activityId, text, role });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`تم تسجيل حضور ${formatNumber(r.data.created)} عضو`);
      setOpen(false);
      setText("");
      setPreview(null);
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (pending) return;
        setOpen(o);
        if (!o) setPreview(null);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <ClipboardList className="h-4 w-4" aria-hidden />
          إضافة بالأكواد
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>إضافة حضور بأكواد الحزب</DialogTitle>
          <DialogDescription>الصق الأكواد، كل كود في سطر، ثم راجع النتيجة قبل التأكيد.</DialogDescription>
        </DialogHeader>
        {preview === null ? (
          <FormField id="bulk-codes" label="أكواد الحزب" hint={PARTY_CODE_HINT}>
            <Textarea
              id="bulk-codes"
              dir="ltr"
              rows={10}
              className="font-mono"
              value={text}
              maxLength={30_000}
              placeholder={PARTY_CODE_EXAMPLE}
              onChange={(e) => setText(e.target.value)}
            />
          </FormField>
        ) : (
          <div className="space-y-4" data-bulk-preview>
            <div className="space-y-1 text-sm" data-bulk="found">
              <p className="font-medium text-brand-green">سيُضافون ({formatNumber(preview.found.length)})</p>
              {preview.found.length > 0 && (
                <ul className="max-h-56 divide-y overflow-y-auto rounded border">
                  {preview.found.map((m) => (
                    <li key={m.partyCode} className="flex items-center gap-3 px-3 py-1.5">
                      <span dir="ltr" className="font-mono">
                        {m.partyCode}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{m.fullName}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {m.center ?? NO_CENTER_LABEL}
                        {m.inactive ? " · غير نشط" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <CodeList kind="notFound" title="غير موجودين أو خارج نطاقك" codes={preview.notFound} />
            <CodeList kind="invalid" title="ليست أكواد حزب صحيحة" codes={preview.invalid} />
            <CodeList kind="already" title="مسجلون بالفعل في الفعالية" codes={preview.already} />
            {preview.repeated > 0 && <p className="text-xs text-muted-foreground">تم تجاهل {formatNumber(preview.repeated)} تكرار في القائمة.</p>}
            <RoleSelect id="bulk-role" value={role} onChange={setRole} />
          </div>
        )}
        <DialogFooter className="gap-2 sm:justify-start">
          {preview === null ? (
            <Button type="button" onClick={onPreview} disabled={pending || !text.trim()}>
              {pending ? "جارٍ المراجعة..." : "معاينة"}
            </Button>
          ) : (
            <>
              <Button type="button" onClick={onConfirm} disabled={pending || preview.found.length === 0}>
                {pending ? "جارٍ التسجيل..." : `تأكيد إضافة ${formatNumber(preview.found.length)} عضو`}
              </Button>
              <Button type="button" variant="outline" onClick={() => setPreview(null)} disabled={pending}>
                تعديل القائمة
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
