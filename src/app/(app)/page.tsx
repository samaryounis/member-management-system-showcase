import type { Metadata } from "next";
import { ClipboardCheck, TriangleAlert, UserCheck, UserPlus, Users } from "lucide-react";
import { PasswordChangedToast } from "@/components/auth/password-changed-toast";
import { DistributionPanel } from "@/components/dashboard/distribution-panel";
import { GrowthPanel } from "@/components/dashboard/growth-panel";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { LatestActivities, MissingData, RecentAudit } from "@/components/dashboard/lists";
import { todayInCairo } from "@/lib/dates";
import { formatNumber } from "@/lib/format";
import { formatPercent } from "@/lib/percent";
import { hasPermission, seesAllCenters } from "@/lib/permissions";
import { monthTrend } from "@/lib/trend";
import { requirePermission } from "@/server/auth";
import { currentBackupWarning } from "@/server/backup-status";
import { dashboardNumbers, dataCompleteness, latestActivities, recentAudit, topRows } from "@/server/stats/dashboard";
import { completenessHistory, recordCompleteness } from "@/server/stats/trends";

export const metadata: Metadata = { title: "لوحة التحكم" };

/**
 * Dashboard (SPEC §9): one screen from 1366×768 up, also with the browser's own bars (the rows share the window height, cards scroll inside), stacked cards
 * below xl. Every number comes from the database and is limited to the user's scope. Detailed charts are in /reports.
 */
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ passwordChanged?: string }> }) {
  const user = await requirePermission("dashboard.view");
  const today = todayInCairo();
  const { passwordChanged } = await searchParams;
  const [n, completeness, history, activities, audit, backup] = await Promise.all([
    dashboardNumbers(user, today),
    dataCompleteness(user),
    completenessHistory(user, today),
    latestActivities(user),
    recentAudit(user),
    user.role === "SUPER_ADMIN" ? currentBackupWarning() : null,
    recordCompleteness(today),
  ]);
  const completePoints = [...history, completeness.total ? completeness.complete / completeness.total : null];

  return (
    <div className="flex flex-col gap-3 xl:-my-2 xl:h-[calc(100dvh-6rem)] xl:max-h-[900px] xl:min-h-[530px]">
      {passwordChanged === "1" && <PasswordChangedToast />}
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h1 className="text-xl font-bold leading-7 text-primary">لوحة التحكم</h1>
        <p className="text-xs text-muted-foreground">
          مرحبًا {user.fullName}
          {!seesAllCenters(user) && " — كل الأرقام من المراكز التي في نطاقك فقط"}
        </p>
        {backup && (
          <p role="alert" className="flex items-center gap-1 text-xs font-medium text-brand-gold-text sm:ms-auto" data-backup-warning>
            <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {backup}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard id="total" label="إجمالي الأعضاء" value={formatNumber(n.total)} raw={n.total} icon={Users} tone="bg-primary-soft text-primary" trend={monthTrend(n.points.total, "percent")} points={n.points.total} />
        <KpiCard
          id="active"
          label="الأعضاء النشطين"
          value={formatNumber(n.active)}
          raw={n.active}
          extra={`${formatPercent(n.active, n.total)} من الإجمالي`}
          icon={UserCheck}
          tone="bg-brand-green-soft text-brand-green"
          trend={monthTrend(n.points.active, "percent")}
          points={n.points.active}
        />
        <KpiCard
          id="new"
          label="أعضاء جدد آخر ٣٠ يوم"
          value={formatNumber(n.newMembers)}
          raw={n.newMembers}
          icon={UserPlus}
          tone="bg-brand-gold-soft text-brand-gold-text"
          trend={monthTrend(n.points.newMembers, "percent")}
          points={n.points.newMembers}
          period="عن الـ ٣٠ يوم السابقة"
        />
        <KpiCard
          id="complete"
          label="نسبة اكتمال البيانات"
          value={formatPercent(completeness.complete, completeness.total)}
          raw={completeness.complete}
          icon={ClipboardCheck}
          tone="bg-brand-gray-soft text-brand-gray-text"
          trend={monthTrend(completePoints, "points")}
          points={completePoints}
          noTrend="تظهر المقارنة بعد شهر من التسجيل"
        />
      </div>

      {/* The growth chart is on the left on wide screens and first on a phone. */}
      <div className="grid min-h-0 gap-3 xl:flex-1 xl:grid-cols-3 xl:grid-rows-[minmax(0,1fr)]">
        <GrowthPanel rows={n.monthly} className="xl:order-2 xl:col-span-2" />
        <DistributionPanel data={{ center: topRows(n.perCenter, 5), occupation: n.perOccupation, status: n.status }} allCenters={n.perCenter} className="xl:order-1" />
      </div>

      <div className="grid min-h-0 gap-3 xl:flex-[1.04] xl:grid-cols-3 xl:grid-rows-[minmax(0,1fr)]">
        <RecentAudit rows={audit} own={user.role === "DATA_ENTRY" || user.role === "READ_ONLY"} showAll={hasPermission(user, "audit.view")} />
        <LatestActivities rows={activities} />
        <MissingData data={completeness} />
      </div>
    </div>
  );
}
