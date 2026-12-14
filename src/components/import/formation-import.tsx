"use client";

import { useRef, useState, useTransition } from "react";
import { Check, Download, FileUp, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";
import { IMPORT_MAX_BYTES } from "@/lib/validation/member-import";
import { confirmFormationImportAction, formationUnregisteredAction, previewFormationImportAction } from "@/server/import/actions";
import type { FormationImportPreview } from "@/server/import/formation-import";
import { IssuesTable } from "./import-preview";

type Done = { assigned: number; unchanged: number; errors: number };

function Counts({ p }: { p: FormationImportPreview }) {
  const tone = (n: number, cls: string) => (n ? cls : "");
  const counts: [label: string, n: number, cls: string][] = [
    ["صفوف تحت صف الأعمدة", p.total, ""],
    ["سيُعيَّنون في مواقعهم", p.assign, tone(p.assign, "text-brand-green")],
    ["مسجلون بالفعل في مواقعهم", p.unchanged, ""],
    ["بها أخطاء", p.errorRows, tone(p.errorRows, "text-destructive")],
    ["منها غير مسجلين (للاستكمال)", p.unregistered, tone(p.unregistered, "text-brand-gold-text")],
    ["بها تنبيهات", p.warningRows, tone(p.warningRows, "text-brand-gold-text")],
    ["مواقع بدون عضو", p.vacant, ""],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4 lg:grid-cols-7">
      {counts.map(([label, n, cls]) => (
        <div key={label} className="rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className={`text-xl font-semibold ${cls}`}>{formatNumber(n)}</dd>
        </div>
      ))}
    </dl>
  );
}

function ValidRows({ p }: { p: FormationImportPreview }) {
  const all = p.assign + p.unchanged;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{all > p.sample.length ? `أول ${formatNumber(p.sample.length)} صف صالح` : "الصفوف الصالحة"}</h3>
      <div className="overflow-x-auto rounded border">
        <Table>
          <TableHeader>
            <TableRow>
              {["الصف", "الموقع التنظيمي", "العضو المسجل", "الأمانة الحالية في ملفه", ""].map((h, i) => (
                <TableHead key={i}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {p.sample.map((r) => (
              <TableRow key={r.row} data-formation-sample-row={r.row} data-change={r.change}>
                <TableCell>{formatNumber(r.row)}</TableCell>
                <TableCell className="font-medium">{r.slot}</TableCell>
                <TableCell className="min-w-40">{r.fullName}</TableCell>
                <TableCell className="text-muted-foreground">{r.current ?? "—"}</TableCell>
                <TableCell>{r.change ? <Badge variant="success">سيُعيَّن</Badge> : <Badge variant="neutral">مسجل بالفعل</Badge>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

/**
 * Formation sheet import (SPEC §12A): file → معاينة → تأكيد التعيين (A) and/or تنزيل ملف استكمال غير المسجلين (D). The browser
 * keeps the file and sends it again for each step; the server keeps nothing between them.
 */
export function FormationImport() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<FormationImportPreview | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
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
  async function send<T>(call: () => Promise<T>): Promise<T | null> {
    try {
      return await call();
    } catch {
      toast.error("تعذر إرسال الملف. إذا عدّلته بعد اختياره فاختره مرة أخرى.");
      return null;
    }
  }
  const form = (extra: Record<string, string> = {}) => {
    const fd = new FormData();
    fd.set("file", file!);
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  };

  function onPreview() {
    if (!file) return;
    if (file.size > IMPORT_MAX_BYTES) return void toast.error(`حجم الملف أكبر من ${formatNumber(IMPORT_MAX_BYTES / 1024 / 1024)} ميجابايت`);
    start(async () => {
      const r = await send(() => previewFormationImportAction(form()));
      setAccepted(false);
      setDone(null);
      setPreview(r?.ok ? r.data : null);
      if (r && !r.ok) toast.error(r.error);
    });
  }
  function onConfirm() {
    if (!file || !preview) return;
    start(async () => {
      const r = await send(() => confirmFormationImportAction(form({ token: preview.token, ...(accepted ? { warningsAccepted: "yes" } : {}) })));
      if (!r) return;
      if (!r.ok) return void toast.error(r.error);
      toast.success(`تم تعيين ${formatNumber(r.data.assigned)} عضو في مواقعهم`);
      reset();
      setDone(r.data);
    });
  }
  function onDownload() {
    if (!file) return;
    start(async () => {
      const r = await send(() => formationUnregisteredAction(form()));
      if (!r) return;
      if (!r.ok) return void toast.error(r.error);
      const url = URL.createObjectURL(new Blob([r.data.csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "formation-unregistered.csv";
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`تم تنزيل ${formatNumber(r.data.count)} صف للاستكمال`);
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
            aria-label="ملف التشكيل"
            className="max-w-xs"
            disabled={pending}
            onChange={(e) => choose(e.target.files?.[0] ?? null)}
          />
          <Button type="button" onClick={onPreview} disabled={!file || pending} variant={preview ? "outline" : "default"}>
            <FileUp className="h-4 w-4" aria-hidden />
            {pending && !preview ? "جارٍ الفحص…" : "معاينة"}
          </Button>
        </div>

        {done && (
          <p role="status" className="rounded-lg bg-brand-green-soft p-4 text-sm" data-formation-import-done={done.assigned}>
            تم تعيين <strong>{formatNumber(done.assigned)}</strong> عضو في مواقعهم.
            {done.unchanged > 0 && ` ${formatNumber(done.unchanged)} كانوا مسجلين بالفعل في مواقعهم.`}
            {done.errors > 0 && ` ${formatNumber(done.errors)} صف به أخطاء لم يُعيَّن: صححه وارفع الملف مرة أخرى.`}
          </p>
        )}

        {preview && (
          <div
            className="space-y-5 border-t pt-5"
            data-formation-import-preview
            data-assign={preview.assign}
            data-unchanged={preview.unchanged}
            data-errors={preview.errorRows}
            data-unregistered={preview.unregistered}
            data-warnings={preview.warningRows}
          >
            <p className="font-semibold text-primary">{preview.title}</p>
            <Counts p={preview} />
            {preview.errors.length > 0 && <IssuesTable issues={preview.errors} kind="errors" title="أخطاء: هذه الصفوف لن تُعيَّن" />}
            {preview.warnings.length > 0 && (
              <IssuesTable issues={preview.warnings} kind="warnings" title="تنبيهات: هذه الصفوف ستُعيَّن بعد موافقتك" />
            )}
            {preview.sample.length > 0 && <ValidRows p={preview} />}
            {preview.warningRows > 0 && preview.assign > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                راجعت التنبيهات وأوافق على التعيين
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={onConfirm} disabled={pending || preview.assign === 0 || (preview.warningRows > 0 && !accepted)}>
                <Check className="h-4 w-4" aria-hidden />
                {pending ? "جارٍ العمل…" : `تأكيد تعيين ${formatNumber(preview.assign)} عضو`}
              </Button>
              {preview.unregistered > 0 && (
                <Button type="button" variant="outline" onClick={onDownload} disabled={pending}>
                  <Download className="h-4 w-4" aria-hidden />
                  ملف استكمال غير المسجلين ({formatNumber(preview.unregistered)})
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={reset} disabled={pending}>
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
