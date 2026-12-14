"use client";

import { useRef, useState, useTransition } from "react";
import { Check, Download, FileUp, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatNumber } from "@/lib/format";
import { IMPORT_MAX_BYTES } from "@/lib/validation/member-import";
import { confirmMemberImportAction, previewMemberImportAction } from "@/server/import/actions";
import type { ImportPreview } from "@/server/import/members-import";
import { ImportPreviewView } from "./import-preview";

/** Members import (SPEC §12): file → معاينة → تأكيد or إلغاء. The browser keeps the file and sends it again on confirm. */
export function MembersImport() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [done, setDone] = useState<{ created: number; errors: number } | null>(null);
  const [pending, start] = useTransition();

  function choose(f: File | null) {
    setFile(f);
    setPreview(null);
    setAccepted(false);
    setDone(null);
  }
  function reset() {
    choose(null);
    if (inputRef.current) inputRef.current.value = "";
  }
  /** A file changed on disk after it was chosen can't be read any more: the request itself fails. */
  async function send<T>(call: () => Promise<T>): Promise<T | null> {
    try {
      return await call();
    } catch {
      toast.error("تعذر إرسال الملف. إذا عدّلته بعد اختياره فاختره مرة أخرى.");
      return null;
    }
  }

  function onPreview() {
    if (!file) return;
    if (file.size > IMPORT_MAX_BYTES) return void toast.error(`حجم الملف أكبر من ${formatNumber(IMPORT_MAX_BYTES / 1024 / 1024)} ميجابايت`);
    start(async () => {
      const fd = new FormData();
      fd.set("file", file);
      const r = await send(() => previewMemberImportAction(fd));
      setAccepted(false);
      setDone(null);
      setPreview(r?.ok ? r.data : null);
      if (r && !r.ok) toast.error(r.error);
    });
  }
  function onConfirm() {
    if (!file || !preview) return;
    start(async () => {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("token", preview.token);
      if (accepted) fd.set("warningsAccepted", "yes");
      const r = await send(() => confirmMemberImportAction(fd));
      if (!r) return;
      if (!r.ok) return void toast.error(r.error);
      toast.success(`تمت إضافة ${formatNumber(r.data.created)} عضو`);
      reset();
      setDone(r.data);
    });
  }

  return (
    <Card className="shadow-card">
      <CardContent className="space-y-5 pt-6">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            aria-label="ملف الأعضاء"
            className="max-w-xs"
            disabled={pending}
            onChange={(e) => choose(e.target.files?.[0] ?? null)}
          />
          <Button type="button" onClick={onPreview} disabled={!file || pending} variant={preview ? "outline" : "default"}>
            <FileUp className="h-4 w-4" aria-hidden />
            {pending && !preview ? "جارٍ الفحص…" : "معاينة"}
          </Button>
          <Button type="button" variant="ghost" asChild>
            <a href="/api/import/template" download>
              <Download className="h-4 w-4" aria-hidden />
              تنزيل النموذج
            </a>
          </Button>
        </div>

        {done && (
          <p role="status" className="rounded-lg bg-brand-green-soft p-4 text-sm" data-import-done={done.created}>
            تمت إضافة <strong>{formatNumber(done.created)}</strong> عضو.
            {done.errors > 0 && ` لم يُضف ${formatNumber(done.errors)} صف به أخطاء: صححها وارفعها في ملف جديد.`}
          </p>
        )}

        {preview && (
          <div className="space-y-5 border-t pt-5" data-import-preview data-valid={preview.valid} data-errors={preview.errorRows}>
            <ImportPreviewView preview={preview} />
            {preview.warningRows > 0 && preview.valid > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                راجعت التنبيهات وأوافق على إضافة هذه الصفوف
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={onConfirm} disabled={pending || preview.valid === 0 || (preview.warningRows > 0 && !accepted)}>
                <Check className="h-4 w-4" aria-hidden />
                {pending ? "جارٍ العمل…" : `تأكيد إضافة ${formatNumber(preview.valid)} عضو`}
              </Button>
              <Button type="button" variant="outline" onClick={reset} disabled={pending}>
                <X className="h-4 w-4" aria-hidden />
                إلغاء
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
