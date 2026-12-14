import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * URL-based pagination (works without JavaScript, back button friendly).
 * `params` are the current search params; only `page` is changed in the links.
 */
export function Pagination({
  basePath,
  params,
  page,
  pageSize,
  total,
}: {
  basePath: string;
  params: Record<string, string | undefined>;
  page: number;
  pageSize: number;
  total: number;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v && k !== "page") q.set(k, v);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const link = (p: number, label: React.ReactNode, disabled: boolean, aria: string) =>
    disabled ? (
      <span aria-disabled className="flex h-9 items-center gap-1 rounded-md border px-3 text-sm text-muted-foreground opacity-50">
        {label}
      </span>
    ) : (
      <Link href={href(p)} aria-label={aria} className={cn("flex h-9 items-center gap-1 rounded-md border bg-card px-3 text-sm hover:bg-muted")}>
        {label}
      </Link>
    );

  return (
    <nav aria-label="الصفحات" className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-muted-foreground">
        {formatNumber(from)}–{formatNumber(to)} من {formatNumber(total)}
      </p>
      <div className="flex items-center gap-2">
        {link(page - 1, <><ChevronRight className="h-4 w-4" aria-hidden />السابق</>, page <= 1, "الصفحة السابقة")}
        <span className="px-2 text-muted-foreground">
          صفحة {formatNumber(page)} من {formatNumber(pages)}
        </span>
        {link(page + 1, <>التالي<ChevronLeft className="h-4 w-4" aria-hidden /></>, page >= pages, "الصفحة التالية")}
      </div>
    </nav>
  );
}

/** Read ?page= safely: a positive integer, at most `max`. */
export function parsePage(value: string | undefined, max = 10_000): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, max) : 1;
}
