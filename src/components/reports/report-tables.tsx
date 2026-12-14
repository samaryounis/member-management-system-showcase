import { Fragment } from "react";
import { formatNumber } from "@/lib/format";
import { formatPercent } from "@/lib/percent";
import { cn } from "@/lib/utils";
import type { ActivityTypeRow, AgeRow, ParticipationRow } from "@/server/stats/reports";
import type { SecretariatRow, Stat } from "@/server/stats/shared";

/** Plain tables with CSS bars: they print exactly as on screen (browser charts don't resize for paper). */

export function ReportSection({ title, note, wide = false, action, children }: { title: string; note?: string; wide?: boolean; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className={cn("min-w-0 break-inside-avoid rounded-xl border bg-card p-5 shadow-card print:rounded-none print:p-3 print:shadow-none", wide && "lg:col-span-2")} data-report={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
      <div className="mt-3 overflow-x-auto">{children}</div>
    </section>
  );
}

const th = "border-b py-1.5 text-start text-xs font-medium text-muted-foreground";
const td = "border-b py-1.5 tabular-nums print:py-1";
const num = "w-20 text-end";

/** "Without …" rows are gray: they are not a place or a committee. */
function Bar({ share, muted = false }: { share: number; muted?: boolean }) {
  return <div className={cn("h-2.5 rounded-e [print-color-adjust:exact]", muted ? "bg-chart-5" : "bg-chart-1")} style={{ width: `${share * 100}%` }} />;
}

export function StatTable({ rows, head, share = true }: { rows: Stat[]; head: string; share?: boolean }) {
  const total = rows.reduce((n, r) => n + r.value, 0);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <table className="w-full text-sm print:text-xs">
      <thead>
        <tr>
          <th className={th}>{head}</th>
          <th className={cn(th, "w-1/3")}>
            <span className="sr-only">رسم</span>
          </th>
          <th className={cn(th, num)}>العدد</th>
          {share && <th className={cn(th, num)}>النسبة</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} data-key={r.key} data-value={r.value}>
            <td className={td}>{r.label}</td>
            <td className={td} aria-hidden>
              <Bar share={r.value / max} muted={r.key === "none"} />
            </td>
            <td className={cn(td, num)}>{formatNumber(r.value)}</td>
            {share && <td className={cn(td, num, "text-muted-foreground")}>{formatPercent(r.value, total)}</td>}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-semibold">
          <td className="py-1.5" colSpan={2}>
            الإجمالي
          </td>
          <td className={cn("py-1.5 tabular-nums", num)}>{formatNumber(total)}</td>
          {share && <td />}
        </tr>
      </tfoot>
    </table>
  );
}

/** `bars`: one value per row, drawn after the first column, against the largest one (or `barMax`). */
function Grid({ head, rows, total, bars, barMax }: { head: string[]; rows: (string | number)[][]; total?: (string | number)[]; bars: number[]; barMax?: number }) {
  const max = barMax ?? Math.max(1, ...bars);
  const cell = (v: string | number) => (typeof v === "number" ? formatNumber(v) : v);
  return (
    <table className="w-full min-w-[420px] text-sm print:min-w-0 print:text-xs">
      <thead>
        <tr>
          {head.map((h, i) => (
            <Fragment key={h}>
              <th className={cn(th, i > 0 && "text-end")}>{h}</th>
              {i === 0 && (
                <th className={cn(th, "w-1/4")}>
                  <span className="sr-only">رسم</span>
                </th>
              )}
            </Fragment>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, n) => (
          <tr key={String(r[0])} data-cells={r.join("|")}>
            {r.map((v, i) => (
              <Fragment key={i}>
                <td className={cn(td, i > 0 && "text-end")}>{cell(v)}</td>
                {i === 0 && (
                  <td className={td} aria-hidden>
                    <Bar share={(bars[n] ?? 0) / max} />
                  </td>
                )}
              </Fragment>
            ))}
          </tr>
        ))}
      </tbody>
      {total && (
        <tfoot>
          <tr className="font-semibold">
            {total.map((v, i) => (
              <td key={i} colSpan={i === 0 ? 2 : 1} className={cn("py-1.5 tabular-nums", i > 0 && "text-end")}>
                {cell(v)}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((n, r) => n + f(r), 0);

export function AgeTable({ rows }: { rows: AgeRow[] }) {
  return (
    <Grid
      bars={rows.map((r) => r.male + r.female)}
      head={["الفئة العمرية", "ذكر", "أنثى", "الإجمالي"]}
      rows={rows.map((r) => [r.label, r.male, r.female, r.male + r.female])}
      total={["الإجمالي", sum(rows, (r) => r.male), sum(rows, (r) => r.female), sum(rows, (r) => r.male + r.female)]}
    />
  );
}

const avgFmt = new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 1 });
const average = (attendance: number, activities: number) => (activities ? avgFmt.format(attendance / activities) : "—");

export function ActivityTypeTable({ rows }: { rows: ActivityTypeRow[] }) {
  const [a, t] = [sum(rows, (r) => r.activities), sum(rows, (r) => r.attendance)];
  return (
    <Grid
      bars={rows.map((r) => r.attendance)}
      head={["النوع", "عدد الفعاليات", "إجمالي الحضور", "متوسط الحضور"]}
      rows={rows.map((r) => [r.label, r.activities, r.attendance, average(r.attendance, r.activities)])}
      total={["الإجمالي", a, t, average(t, a)]}
    />
  );
}

/** Members per secretariat, by level; «بدون أمانة» as the last line (not part of the bars). */
export function SecretariatTable({ rows, none }: { rows: SecretariatRow[]; none: number }) {
  const r = (f: (x: SecretariatRow) => number) => sum(rows, f);
  return (
    <>
      <Grid
        bars={rows.map((x) => x.total)}
        head={["الأمانة", "المحافظة", "المراكز", "منها مركز غير مركز العضو", "الإجمالي"]}
        rows={rows.map((x) => [x.label, x.governorate, x.centers, x.otherCenter, x.total])}
        total={["الإجمالي", r((x) => x.governorate), r((x) => x.centers), r((x) => x.otherCenter), r((x) => x.total)]}
      />
      <p className="mt-2 text-xs text-muted-foreground" data-key="none" data-value={none}>
        أعضاء بدون أمانة: {formatNumber(none)}
      </p>
    </>
  );
}

export function ParticipationTable({ rows }: { rows: ParticipationRow[] }) {
  return (
    <Grid
      bars={rows.map((r) => (r.members ? r.participants / r.members : 0))}
      barMax={1}
      head={["المركز", "أعضاء المركز", "شاركوا مرة على الأقل", "نسبة المشاركة", "إجمالي مرات الحضور"]}
      rows={rows.map((r) => [r.label, r.members, r.participants, formatPercent(r.participants, r.members), r.attendance])}
    />
  );
}
