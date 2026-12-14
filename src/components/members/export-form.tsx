import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

const SENSITIVE = [
  ["phone", "رقم الموبايل"],
  ["nationalId", "الرقم القومي كاملًا"],
] as const;

/** «تصدير» of the search results: a plain GET form, so the browser just downloads the file. */
export function ExportForm({ params, sensitive }: { params: Readonly<Record<string, string>>; sensitive: boolean }) {
  return (
    <form method="get" action="/api/members/export" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 text-sm" data-export-form>
      {Object.entries(params).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {sensitive && (
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <legend className="sr-only">أعمدة إضافية</legend>
          <span className="text-muted-foreground">إضافة أعمدة حساسة:</span>
          {SENSITIVE.map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input type="checkbox" name="cols" value={value} className="h-4 w-4 accent-primary" autoComplete="off" />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      <Button type="submit" variant="outline" size="sm" className="ms-auto">
        <Download className="h-4 w-4" aria-hidden />
        تصدير كل النتائج (CSV)
      </Button>
    </form>
  );
}
