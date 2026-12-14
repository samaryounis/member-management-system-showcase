"use client";

import { ChartPie, Table2 } from "lucide-react";
import { formatNumber } from "@/lib/format";
import type { Stat } from "@/server/stats/shared";

/** «عرض كجدول»: switches a chart to the same numbers as a table. */
export function TableToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const label = on ? "عرض كرسم" : "عرض كجدول";
  const Icon = on ? ChartPie : Table2;
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => onChange(!on)}
      className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className="h-4 w-4" aria-hidden />
    </button>
  );
}

export function StatRows({ rows, title }: { rows: Stat[]; title: string }) {
  return (
    <div className="h-full overflow-y-auto" tabIndex={0} role="region" aria-label={title}>
      <table className="w-full text-xs" data-chart-table={title}>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b last:border-0" data-key={r.key} data-value={r.value}>
              <th scope="row" className="py-1.5 text-start font-normal">
                {r.label}
              </th>
              <td className="py-1.5 pl-2 text-end tabular-nums">{formatNumber(r.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
