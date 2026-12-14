"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { formatNumber } from "@/lib/format";
import { formatPercent } from "@/lib/percent";
import type { Stat } from "@/server/stats/shared";
import { StatTooltip } from "./tooltip";

interface Paint {
  fill: string;
  /** light fills are below 3:1 on white, so they get a darker outline (SPEC §3); in dark mode the outline is the fill */
  outline?: string;
}
const RED: Paint = { fill: "hsl(var(--chart-1))" };
const CHARCOAL: Paint = { fill: "hsl(var(--chart-2))" };
const GOLD: Paint = { fill: "hsl(var(--chart-3))", outline: "hsl(var(--chart-3-outline))" };
const GREEN: Paint = { fill: "hsl(var(--chart-4))" };
const GRAY: Paint = { fill: "hsl(var(--chart-5))" };
const LIGHT_RED: Paint = { fill: "hsl(var(--chart-6))", outline: "hsl(var(--chart-6-outline))" };

/** Fixed color per status, so it never changes meaning; gray = the rest. Centers take the others in order. */
const FIXED: Readonly<Record<string, Paint>> = {
  EMPLOYED: RED,
  STUDENT: CHARCOAL,
  GRADUATE: GOLD,
  NOT_WORKING: GRAY,
  RETIRED: GREEN,
  ACTIVE: GREEN,
  INACTIVE: GRAY,
  other: GRAY,
};
const ORDER = [RED, CHARCOAL, GOLD, GREEN, LIGHT_RED, GRAY];
const paint = (key: string, i: number): Paint => FIXED[key] ?? ORDER[i % ORDER.length]!;

/** Donut with a legend that carries every name, count and share in text. */
export function DonutChart({ rows, label }: { rows: Stat[]; label: string }) {
  const total = rows.reduce((n, r) => n + r.value, 0);
  const painted = rows.map((r, i) => ({ ...r, ...paint(r.key, i) }));
  const shown = painted.filter((r) => r.value > 0);
  return (
    <div className="flex h-full items-center gap-3">
      <div dir="ltr" role="img" aria-label={label} className="relative aspect-square h-full max-h-32 shrink-0">
        <div dir="rtl" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-base font-semibold leading-tight">{formatNumber(total)}</span>
          <span className="text-[11px] text-muted-foreground">عضو</span>
        </div>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart accessibilityLayer={false} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
            <Pie data={shown} dataKey="value" nameKey="label" innerRadius="64%" outerRadius="97%" paddingAngle={shown.length > 1 ? 2 : 0} startAngle={90} endAngle={450} stroke="none" isAnimationActive={false}>
              {shown.map((r) => (
                <Cell key={r.key} fill={r.fill} stroke={r.outline ?? "none"} />
              ))}
            </Pie>
            <Tooltip content={<StatTooltip total={total} />} isAnimationActive={false} wrapperStyle={{ zIndex: 10 }} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="max-h-full min-w-0 flex-1 space-y-1 overflow-y-auto py-0.5 text-xs">
        {painted.map((r) => (
          <li key={r.key} className="flex items-center gap-1.5 ps-0.5 leading-4" data-slice={r.key} data-value={r.value}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: r.fill, outline: r.outline ? `1px solid ${r.outline}` : undefined }} />
            <span className="min-w-0 flex-1 truncate" title={r.label}>
              {r.label}
            </span>
            <span className="tabular-nums">{formatNumber(r.value)}</span>
            <span className="w-11 text-end tabular-nums text-muted-foreground">{formatPercent(r.value, total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
