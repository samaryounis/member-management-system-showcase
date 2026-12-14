import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/** `المراكز › ديروط › قرية …` — every part but the last is a link back up (SPEC §7A). */
export function Breadcrumb({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="مسار التصفح" className="text-sm">
      <ol className="flex flex-wrap items-center gap-1 text-muted-foreground">
        {items.map((it, i) => (
          <li key={i} className="flex min-w-0 items-center gap-1">
            {i > 0 && <ChevronLeft className="h-3.5 w-3.5 shrink-0" aria-hidden />}
            {it.href && i < items.length - 1 ? (
              <Link href={it.href} className="hover:text-primary hover:underline">
                {it.label}
              </Link>
            ) : (
              <span aria-current="page" className="min-w-0 font-medium text-foreground [overflow-wrap:anywhere]">
                {it.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
