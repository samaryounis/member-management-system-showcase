import { formatNumber } from "@/lib/format";
import { formatPercent } from "@/lib/percent";

/** Recharts passes these props; only the first value is used (every chart here has one series). */
export function StatTooltip({ active, payload, total }: { active?: boolean; payload?: readonly { payload?: { label?: string; value?: number } }[]; total?: number }) {
  const row = payload?.[0]?.payload;
  if (!active || !row || row.value === undefined) return null;
  return (
    <div dir="rtl" className="rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
      <p className="text-xs text-muted-foreground">{row.label}</p>
      <p className="font-semibold">
        {formatNumber(row.value)} عضو
        {total ? <span className="ms-1 font-normal text-muted-foreground">({formatPercent(row.value, total)})</span> : null}
      </p>
    </div>
  );
}
