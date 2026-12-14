import Link from "next/link";
import { CalendarDays, IdCard, KeyRound, ListChecks, LogIn, Settings, Upload, User, UserCog, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { auditActionLabel } from "@/lib/audit-labels";
import { todayInCairo } from "@/lib/dates";
import { formatDate, formatDateTime, formatNumber, formatTimeAgo } from "@/lib/format";
import { ACTIVITY_TYPE_LABELS } from "@/lib/member-labels";
import { MISSING_LABELS } from "@/lib/missing-data";
import { formatPercent } from "@/lib/percent";
import type { Completeness, latestActivities, recentAudit } from "@/server/stats/dashboard";
import { Panel } from "./panel";

type Rows<F extends (...args: never[]) => Promise<unknown>> = Awaited<ReturnType<F>>;

const LIST = "min-h-0 divide-y xl:flex-1 xl:overflow-y-auto";
const Empty = ({ children }: { children: string }) => <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>;

/** By the first part of the action code; the more exact entries come first. */
const AUDIT_ICONS: readonly [prefix: string, icon: LucideIcon][] = [
  ["auth.password", KeyRound],
  ["auth.", LogIn],
  ["user.", UserCog],
  ["settings.", Settings],
  ["idCard.", IdCard],
  ["nationalId.", IdCard],
  ["formation.", IdCard],
  ["member.", User],
  ["activity.", CalendarDays],
  ["village.", Upload],
];
const auditIcon = (action: string) => AUDIT_ICONS.find(([p]) => action.startsWith(p))?.[1] ?? ListChecks;

export function RecentAudit({ rows, own, showAll }: { rows: Rows<typeof recentAudit>; own: boolean; showAll: boolean }) {
  return (
    <Panel title={own ? "آخر عملياتك" : "آخر العمليات"} href={showAll ? "/audit" : undefined}>
      {rows.length === 0 && <Empty>لا توجد عمليات بعد</Empty>}
      <ul className={LIST}>
        {rows.map((r) => {
          const Icon = auditIcon(r.action);
          return (
            <li key={r.id} className="flex items-center gap-2 py-[3px] text-xs" data-audit-entry={r.id}>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Icon className="h-3.5 w-3.5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 leading-4">
                <p className="truncate">
                  {auditActionLabel(r.action)}
                  {r.partyCode && (
                    <span dir="ltr" className="mr-1.5 font-mono text-[11px] text-muted-foreground">
                      {r.partyCode}
                    </span>
                  )}
                </p>
                {!own && <p className="truncate text-[11px] text-muted-foreground">{r.actor ?? "بدون مستخدم"}</p>}
              </div>
              <time dateTime={r.createdAt.toISOString()} title={formatDateTime(r.createdAt)} className="shrink-0 text-[11px] text-muted-foreground">
                {formatTimeAgo(r.createdAt)}
              </time>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function LatestActivities({ rows }: { rows: Rows<typeof latestActivities> }) {
  const today = todayInCairo();
  return (
    <Panel title="أحدث الفعاليات" href="/activities">
      {rows.length === 0 && <Empty>لا توجد فعاليات بعد</Empty>}
      <ul className={LIST}>
        {rows.map((a) => (
          <li key={a.id} className="flex items-center gap-2 py-[3px] text-xs" data-activity={a.id}>
            <div className="min-w-0 flex-1 leading-4">
              <Link href={`/activities/${a.id}`} title={a.title} className="block truncate font-medium hover:text-primary hover:underline">
                {a.title}
              </Link>
              <p className="truncate text-[11px] text-muted-foreground">
                {formatDate(a.date)} · {ACTIVITY_TYPE_LABELS[a.type]}
              </p>
            </div>
            {(a.cancelledAt || a.date > today) && <Badge className="px-1.5 py-0 text-[11px]" variant={a.cancelledAt ? "neutral" : "warning"}>{a.cancelledAt ? "ملغاة" : "قادمة"}</Badge>}
            <span className="shrink-0 text-[11px] text-muted-foreground">{formatNumber(a.attendees)} حضور</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** One bar per item = the share that HAS it; each row opens the members who don't. */
export function MissingData({ data }: { data: Completeness }) {
  return (
    <Panel title="البيانات الناقصة" href="/search?run=1&missing=any">
      <ul className="flex min-h-0 flex-col justify-between gap-1 xl:flex-1 xl:overflow-y-auto">
        {data.items.map(({ item, missing }) => {
          const has = data.total - missing;
          return (
            <li key={item} data-missing-item={item} data-value={missing}>
              <Link href={`/search?run=1&missing=${item}`} className="block rounded-md px-1 py-0.5 text-xs hover:bg-muted">
                <span className="flex items-baseline justify-between gap-2 leading-4">
                  <span>{MISSING_LABELS[item]}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {formatNumber(missing)} ناقص · <span className="text-foreground">{formatPercent(has, data.total)}</span> مكتمل
                  </span>
                </span>
                <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-brand-green" style={{ width: `${data.total ? (has / data.total) * 100 : 0}%` }} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
