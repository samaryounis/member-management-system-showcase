"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toCsv } from "@/lib/csv";
import { formatNumber } from "@/lib/format";
import type { ImportIssue, ImportPreview } from "@/server/import/members-import";

const ISSUES_SHOWN = 200;

/** Errors or warnings by row. Long lists: the first ones here, all of them as a file. */
export function IssuesTable({ issues, kind, title }: { issues: ImportIssue[]; kind: "errors" | "warnings"; title?: string }) {
  function download() {
    const csv = toCsv([["الصف", "العمود", "الرسالة"], ...issues.map((i) => [i.row, i.column, i.message])]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `import-${kind}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section className="space-y-2" data-import-issues={kind}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title ?? (kind === "errors" ? "أخطاء: هذه الصفوف لن تُضاف" : "تنبيهات: هذه الصفوف ستُضاف بعد موافقتك")}</h3>
        <Button type="button" variant="ghost" size="sm" onClick={download}>
          <Download className="h-4 w-4" aria-hidden />
          تنزيل القائمة
        </Button>
      </div>
      <div className="max-h-72 overflow-y-auto rounded border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12 sm:w-20">الصف</TableHead>
              <TableHead className="w-24 sm:w-48">العمود</TableHead>
              <TableHead>{kind === "errors" ? "الخطأ" : "التنبيه"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {issues.slice(0, ISSUES_SHOWN).map((e, i) => (
              <TableRow key={i} data-issue-row={e.row}>
                <TableCell>{formatNumber(e.row)}</TableCell>
                <TableCell>{e.column || "الصف كله"}</TableCell>
                <TableCell className={kind === "errors" ? "text-destructive" : "text-brand-gold-text"}>{e.message}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {issues.length > ISSUES_SHOWN && (
        <p className="text-xs text-muted-foreground">
          أول {formatNumber(ISSUES_SHOWN)} من {formatNumber(issues.length)}. نزّل القائمة لرؤية الكل.
        </p>
      )}
    </section>
  );
}

function SampleTable({ preview }: { preview: ImportPreview }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{preview.valid > preview.sample.length ? `أول ${formatNumber(preview.sample.length)} صف صالح` : "الصفوف الصالحة"}</h3>
      <div className="rounded border">
        <Table>
          <TableHeader>
            <TableRow>
              {["الصف", "كود الحزب", "الاسم", "المركز", "الوحدة الحزبية", "المنصب", "تاريخ الانضمام"].map((h) => (
                <TableHead key={h}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {preview.sample.map((r) => (
              <TableRow key={r.row} data-sample-row={r.row}>
                <TableCell>{formatNumber(r.row)}</TableCell>
                <TableCell dir="ltr" className="text-right font-mono">
                  {r.partyCode ?? "—"}
                </TableCell>
                <TableCell className="min-w-40">{r.fullName}</TableCell>
                <TableCell>{r.center}</TableCell>
                <TableCell>{r.unit ?? "—"}</TableCell>
                <TableCell>{r.position}</TableCell>
                <TableCell dir="ltr" className="whitespace-nowrap text-right">
                  {r.joinDate}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

export function ImportPreviewView({ preview }: { preview: ImportPreview }) {
  const warn = (n: number) => (n ? "text-brand-gold-text" : "");
  const counts: [label: string, n: number, tone: string][] = [
    ["صفوف الملف", preview.total, ""],
    ["صالحة", preview.valid, "text-brand-green"],
    ["بها أخطاء", preview.errorRows, preview.errorRows ? "text-destructive" : ""],
    ["بها تنبيهات", preview.warningRows, warn(preview.warningRows)],
    ["بدون موافقة مسجلة", preview.noConsent, warn(preview.noConsent)],
  ];
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
        {counts.map(([label, n, tone]) => (
          <div key={label} className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={`text-xl font-semibold ${tone}`}>{formatNumber(n)}</dd>
          </div>
        ))}
      </dl>
      {preview.perCenter.length > 0 && (
        <p className="text-sm text-muted-foreground">
          الأعضاء الجدد حسب المركز: {preview.perCenter.map((p) => `${p.center} (${formatNumber(p.count)})`).join("، ")}
        </p>
      )}
      {preview.errors.length > 0 && <IssuesTable issues={preview.errors} kind="errors" />}
      {preview.warnings.length > 0 && <IssuesTable issues={preview.warnings} kind="warnings" />}
      {preview.sample.length > 0 && <SampleTable preview={preview} />}
    </>
  );
}
