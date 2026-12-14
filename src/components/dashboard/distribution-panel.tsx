"use client";

import { useState } from "react";
import { DonutChart } from "@/components/charts/donut-chart";
import { Segmented } from "@/components/charts/segmented";
import { StatRows, TableToggle } from "@/components/charts/table-view";
import type { Stat } from "@/server/stats/shared";
import { Panel } from "./panel";

const VIEWS = [
  { value: "center", label: "حسب المركز" },
  { value: "occupation", label: "الحالة المهنية" },
  { value: "status", label: "نشط وغير نشط" },
] as const;
type View = (typeof VIEWS)[number]["value"];

/** توزيع الأعضاء. `center` is already cut to the top 5 + «أخرى»; the table view lists every center. */
export function DistributionPanel({ data, allCenters, className }: { data: Record<View, Stat[]>; allCenters: Stat[]; className?: string }) {
  const [view, setView] = useState<View>("center");
  const [table, setTable] = useState(false);
  const rows = data[view];
  const empty = rows.every((r) => r.value === 0);
  return (
    <Panel title="توزيع الأعضاء" className={className} action={<TableToggle on={table} onChange={setTable} />}>
      <Segmented label="التوزيع" options={VIEWS} value={view} onChange={setView} />
      <div className="mt-2 h-40 min-h-0 xl:h-auto xl:flex-1">
        {table ? (
          <StatRows rows={view === "center" ? allCenters : rows} title="توزيع الأعضاء" />
        ) : empty ? (
          <p className="pt-12 text-center text-sm text-muted-foreground">لا توجد بيانات</p>
        ) : (
          <DonutChart rows={rows} label={`توزيع الأعضاء: ${VIEWS.find((v) => v.value === view)!.label}`} />
        )}
      </div>
    </Panel>
  );
}
