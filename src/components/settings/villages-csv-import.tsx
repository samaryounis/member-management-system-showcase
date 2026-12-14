"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Download, FileUp, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";
import { confirmVillagesCsvAction, previewVillagesCsvAction } from "@/server/structure/actions";
import type { VillagesCsvPreview } from "@/server/structure/villages-csv";

const TEMPLATE = "﻿center,village\r\nديروط,قرية مثال\r\n";

/**
 * Villages CSV import (SPEC §7A): pick file → معاينة (counts, errors, first rows) → تأكيد. The browser keeps the File,
 * so confirm sends the same file again and the server re-validates it.
 */
export function VillagesCsvImport() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<VillagesCsvPreview | null>(null);
  const [pending, start] = useTransition();

  const send = (action: typeof previewVillagesCsvAction | typeof confirmVillagesCsvAction) => {
    const fd = new FormData();
    if (file) fd.set("file", file);
    return action(fd);
  };
  const reset = () => {
    setFile(null);
    setPreview(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  function onPreview() {
    start(async () => {
      const r = await send(previewVillagesCsvAction);
      if (r.ok) setPreview(r.data as VillagesCsvPreview);
      else {
        setPreview(null);
        toast.error(r.error);
      }
    });
  }
  function onConfirm() {
    start(async () => {
      const r = await send(confirmVillagesCsvAction);
      if (!r.ok) return void toast.error(r.error);
      const { created, skipped } = r.data as { created: number; skipped: number };
      toast.success(`تمت إضافة ${formatNumber(created)} قرية${skipped ? ` — تم تخطي ${formatNumber(skipped)} صف` : ""}`);
      reset();
      router.refresh();
    });
  }

  return (
    <Card className="shadow-card">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">استيراد قرى من ملف CSV</CardTitle>
        <p className="text-sm text-muted-foreground">
          عمودان: <span dir="ltr" className="font-mono">center,village</span> (المركز، القرية). القرية المكررة في نفس المركز تُرفض، ونفس الاسم في
          مركزين مختلفين مسموح. احفظ الملف من Excel بصيغة «CSV UTF-8».
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            aria-label="ملف القرى"
            className="max-w-xs"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPreview(null);
            }}
          />
          <Button type="button" variant="outline" onClick={onPreview} disabled={!file || pending}>
            <FileUp className="h-4 w-4" aria-hidden />
            معاينة
          </Button>
          <Button type="button" variant="ghost" asChild>
            <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`} download="villages-template.csv">
              <Download className="h-4 w-4" aria-hidden />
              نموذج الملف
            </a>
          </Button>
        </div>

        {preview && (
          <div className="space-y-4 rounded-lg border p-4" data-villages-preview>
            <p className="text-sm">
              <strong>{formatNumber(preview.total)}</strong> صف — <span className="text-brand-green">{formatNumber(preview.valid)} صالح</span> —{" "}
              <span className={preview.errors.length ? "text-destructive" : ""}>{formatNumber(preview.errors.length)} خطأ</span>
            </p>
            {preview.perCenter.length > 0 && (
              <p className="text-sm text-muted-foreground">
                {preview.perCenter.map((p) => `${p.center}: ${formatNumber(p.count)}`).join(" · ")}
              </p>
            )}
            {preview.errors.length > 0 && (
              <div className="max-h-60 overflow-y-auto rounded border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-20">الصف</TableHead>
                      <TableHead>الخطأ (لن يُستورد)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.errors.map((e) => (
                      <TableRow key={e.line}>
                        <TableCell>{formatNumber(e.line)}</TableCell>
                        <TableCell className="text-destructive">{e.message}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            {preview.sample.length > 0 && (
              <div className="rounded border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-20">الصف</TableHead>
                      <TableHead>المركز</TableHead>
                      <TableHead>القرية</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.sample.map((r) => (
                      <TableRow key={r.line}>
                        <TableCell>{formatNumber(r.line)}</TableCell>
                        <TableCell>{r.center}</TableCell>
                        <TableCell>{r.village}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {preview.valid > preview.sample.length && (
                  <p className="p-2 text-xs text-muted-foreground">
                    أول {formatNumber(preview.sample.length)} صف فقط من {formatNumber(preview.valid)}.
                  </p>
                )}
              </div>
            )}
            <div className="flex gap-2">
              <Button type="button" onClick={onConfirm} disabled={pending || preview.valid === 0}>
                <Check className="h-4 w-4" aria-hidden />
                تأكيد استيراد {formatNumber(preview.valid)} قرية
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
