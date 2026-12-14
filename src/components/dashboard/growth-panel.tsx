"use client";

import { useState } from "react";
import { MonthlyAreaChart } from "@/components/charts/monthly-area-chart";
import { Segmented } from "@/components/charts/segmented";
import { StatRows, TableToggle } from "@/components/charts/table-view";
import type { Stat } from "@/server/stats/shared";
import { Panel } from "./panel";

const PERIODS = [
  { value: "3", label: "٣ أشهر" },
  { value: "6", label: "٦ أشهر" },
  { value: "12", label: "١٢ شهرًا" },
] as const;

/** نمو العضوية: new members per month (join date). `rows` = the last 12 months; the toggle only shortens them. */
export function GrowthPanel({ rows, className }: { rows: Stat[]; className?: string }) {
  const [months, setMonths] = useState<(typeof PERIODS)[number]["value"]>("12");
  const [table, setTable] = useState(false);
  const shown = rows.slice(-Number(months));
  return (
    <Panel
      title="نمو العضوية"
      note="أعضاء جدد كل شهر، والشهر الحالي حتى اليوم"
      className={className}
      action={
        <div className="flex items-center gap-1.5">
          <Segmented label="الفترة" options={PERIODS} value={months} onChange={setMonths} />
          <TableToggle on={table} onChange={setTable} />
        </div>
      }
    >
      <div className="h-52 min-h-0 xl:h-auto xl:flex-1">{table ? <StatRows rows={shown} title="نمو العضوية" /> : <MonthlyAreaChart rows={shown} label="الأعضاء الجدد شهريًا" />}</div>
    </Panel>
  );
}
