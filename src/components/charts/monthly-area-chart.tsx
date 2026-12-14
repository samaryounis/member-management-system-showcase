"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatNumber } from "@/lib/format";
import type { Stat } from "@/server/stats/shared";
import { StatTooltip } from "./tooltip";

const AXIS_TEXT = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };

/** Members who joined per month; time runs from right to left, as the page is read. */
export function MonthlyAreaChart({ rows, label }: { rows: Stat[]; label: string }) {
  const name = (key: string) => rows.find((r) => r.key === key)?.label ?? "";
  return (
    <div dir="ltr" role="img" aria-label={label} className="h-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 8, right: 0, left: 28, bottom: 0 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="key" reversed tickFormatter={name} tickLine={false} axisLine={{ stroke: "hsl(var(--border))" }} tick={AXIS_TEXT} minTickGap={16} />
          <YAxis orientation="right" allowDecimals={false} tickFormatter={(v: number) => formatNumber(v)} tickLine={false} axisLine={false} width={36} tick={AXIS_TEXT} />
          <Tooltip content={<StatTooltip />} cursor={{ stroke: "hsl(var(--brand-gray))" }} isAnimationActive={false} />
          <Area
            type="linear"
            dataKey="value"
            stroke="hsl(var(--chart-1))"
            strokeWidth={2}
            fill="hsl(var(--chart-1))"
            fillOpacity={0.1}
            dot={{ r: 4, fill: "hsl(var(--chart-1))", fillOpacity: 1, stroke: "hsl(var(--card))", strokeWidth: 2 }}
            activeDot={{ r: 5, stroke: "hsl(var(--card))", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
