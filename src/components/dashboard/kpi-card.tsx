import { ArrowDown, ArrowUp, type LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { formatPercent } from "@/lib/percent";
import type { Trend } from "@/lib/trend";
import { cn } from "@/lib/utils";

const W = 72;
const H = 26;

/** Last 6 months, oldest on the right (as the page is read). Shape only: the numbers are the card itself. */
function Sparkline({ values }: { values: readonly (number | null)[] }) {
  const known = values.flatMap((v, i) => (v === null ? [] : [{ v, i }]));
  if (known.length < 2) return null;
  const min = Math.min(...known.map((p) => p.v));
  const range = Math.max(...known.map((p) => p.v)) - min;
  const at = known.map(({ v, i }) => [W - 3 - (i / (values.length - 1)) * (W - 6), range ? H - 3 - ((v - min) / range) * (H - 6) : H / 2] as const);
  const line = at.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ");
  const [x, y] = at.at(-1)!;
  return (
    <svg width={W} height={H} aria-hidden className="shrink-0 text-chart-1" data-sparkline>
      <polygon points={`${at[0]![0]},${H} ${line} ${x},${H}`} fill="currentColor" opacity={0.1} />
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x} cy={y} r={2.5} fill="currentColor" />
    </svg>
  );
}

const pointsFmt = new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 1 });

function Change({ trend, period, noTrend }: { trend: Trend | null; period: string; noTrend: string }) {
  if (!trend) return <span className="text-muted-foreground">{noTrend}</span>;
  if (trend.direction === "same") return <span className="text-muted-foreground">بدون تغيير {period}</span>;
  const up = trend.direction === "up";
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <>
      <span className={cn("inline-flex items-center gap-0.5 font-semibold", up ? "text-brand-green" : "text-primary")}>
        <Icon className="h-3 w-3" aria-hidden />
        <span className="sr-only">{up ? "زيادة" : "انخفاض"}</span>
        {trend.unit === "percent" ? formatPercent(trend.size, 1) : `${pointsFmt.format(trend.size)} نقطة`}
      </span>{" "}
      <span className="text-muted-foreground">{period}</span>
    </>
  );
}

export function KpiCard({ id, label, value, raw, extra, icon: Icon, tone, trend, points, period = "عن الشهر الماضي", noTrend = "لا توجد مقارنة" }: {
  id: string;
  label: string;
  value: string;
  raw: number;
  /** short note at the end of the label line */
  extra?: string;
  icon: LucideIcon;
  /** icon colors */
  tone: string;
  trend: Trend | null;
  points: readonly (number | null)[];
  period?: string;
  noTrend?: string;
}) {
  return (
    <Card className="min-w-0 p-3 shadow-card" data-stat={id} data-value={raw}>
      <div className="flex items-center gap-2">
        <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full", tone)}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">{label}</p>
        {extra && <span className="shrink-0 text-[11px] leading-4">{extra}</span>}
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="whitespace-nowrap text-2xl font-bold leading-8">{value}</p>
        <Sparkline values={points} />
      </div>
      <p className="text-[11px] leading-4">
        <Change trend={trend} period={period} noTrend={noTrend} />
      </p>
    </Card>
  );
}
