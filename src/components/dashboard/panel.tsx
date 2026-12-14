import Link from "next/link";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Compact dashboard card: one header line, and a body that fills the height left and scrolls inside when it must. */
export function Panel({ title, note, action, href, className, children }: { title: string; note?: string; action?: React.ReactNode; href?: string; className?: string; children: React.ReactNode }) {
  return (
    <Card className={cn("flex min-h-0 min-w-0 flex-col px-3.5 py-2.5 shadow-card", className)} data-panel={title}>
      <div className="mb-1 flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold">
          {title}
          {note && <span className="ms-2 text-[11px] font-normal text-muted-foreground">{note}</span>}
        </h2>
        {action}
        {href && (
          <Link href={href} className="text-xs text-primary hover:underline" aria-label={`${title}: عرض الكل`}>
            عرض الكل
          </Link>
        )}
      </div>
      {children}
    </Card>
  );
}
