import type { Metadata } from "next";
import Link from "next/link";
import { Filter, X } from "lucide-react";
import { BrandLogo } from "@/components/common/brand-logo";
import { FormField, NativeSelect } from "@/components/common/form-field";
import { PrintButton } from "@/components/common/print-button";
import { CenterPicker } from "@/components/reports/center-picker";
import { ActivityTypeTable, AgeTable, ParticipationTable, ReportSection, SecretariatTable, StatTable } from "@/components/reports/report-tables";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { GOVERNORATE_NAME, PARTY_NAME } from "@/lib/constants";
import { toIsoDate } from "@/lib/dates";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import { seesAllCenters } from "@/lib/permissions";
import type { SearchParamsInput } from "@/lib/validation/member-filters";
import { parseReportFilters, reportFilterKey, type ReportFilters } from "@/lib/validation/report";
import { requirePermission } from "@/server/auth";
import { buildReport, reportCenterOptions, villageReport } from "@/server/stats/reports";

export const metadata: Metadata = { title: "التقارير" };

function periodText(f: ReportFilters): string {
  if (f.from && f.to) return `من ${formatDate(f.from)} إلى ${formatDate(f.to)}`;
  if (f.from) return `من ${formatDate(f.from)}`;
  return f.to ? `حتى ${formatDate(f.to)}` : "كل الفترات";
}

/** Reports (SPEC §10): aggregates only, by period and center, printable. */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<SearchParamsInput> }) {
  const user = await requirePermission("report.view");
  const sp = await searchParams;
  const f = parseReportFilters(sp);
  const [options, r, villages] = await Promise.all([reportCenterOptions(user), buildReport(user, f), villageReport(user, f, typeof sp.vc === "string" ? sp.vc : undefined)]);
  const filtered = Object.keys(f).length > 0;
  const all = seesAllCenters(user);
  const center = options.centers.find((c) => c.id === f.centerId);
  const scope =
    f.centerId === undefined ? (all ? "كل المراكز" : "المراكز التي في نطاقك") : f.centerId === "none" && all ? NO_CENTER_LABEL : center ? `مركز ${center.name}` : "مركز خارج نطاقك";
  const joinsNote = r.joins.unit === "year" ? "بالسنة، لأن الفترة أطول من ٣ سنوات." : f.from || f.to ? "بالشهر." : "بالشهر، آخر ١٢ شهرًا.";
  const limited = f.centerId !== undefined || !all;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-primary">التقارير</h1>
          <p className="text-sm text-muted-foreground">أرقام مجمعة فقط، بدون أي بيانات شخصية.</p>
        </div>
        <PrintButton />
      </div>

      <Card className="shadow-card print:hidden">
        <CardContent className="space-y-3 pt-6">
          <form key={reportFilterKey(f)} method="get" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
            <FormField id="from" label="من تاريخ">
              <Input id="from" name="from" type="date" defaultValue={f.from ? toIsoDate(f.from) : ""} />
            </FormField>
            <FormField id="to" label="إلى تاريخ">
              <Input id="to" name="to" type="date" defaultValue={f.to ? toIsoDate(f.to) : ""} />
            </FormField>
            <FormField id="center" label="المركز">
              <NativeSelect id="center" name="center" defaultValue={f.centerId === undefined ? "" : String(f.centerId)}>
                <option value="">الكل</option>
                {options.allowNoCenter && <option value="none">{NO_CENTER_LABEL} (بدون مركز)</option>}
                {options.centers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <div className="flex gap-2">
              <Button type="submit">
                <Filter className="h-4 w-4" aria-hidden />
                عرض
              </Button>
              {filtered && (
                <Button asChild variant="outline">
                  <Link href="/reports">
                    <X className="h-4 w-4" aria-hidden />
                    مسح
                  </Link>
                </Button>
              )}
            </div>
          </form>
          {f.from && f.to && f.from > f.to && (
            <p role="alert" className="text-sm text-destructive">
              تاريخ البداية بعد تاريخ النهاية، لذلك لا توجد نتائج.
            </p>
          )}
          <p className="text-xs text-muted-foreground">الفترة تعني تاريخ الانضمام في تقارير الأعضاء، وتاريخ الفعالية في تقارير الفعاليات.</p>
        </CardContent>
      </Card>

      <header className="hidden items-center gap-4 border-b-2 border-primary pb-3 print:flex">
        <BrandLogo height={56} />
        <div className="flex-1">
          <p className="font-bold">{PARTY_NAME}</p>
          <p className="text-xs">أمانة محافظة {GOVERNORATE_NAME} — أمانة العضوية</p>
        </div>
        <div className="text-left text-xs">
          <p>{formatDateTime(new Date())}</p>
          <p>طبع بواسطة: {user.fullName}</p>
        </div>
      </header>

      <p className="font-medium" data-report-total={r.total}>
        {scope} — {periodText(f)}: {formatNumber(r.total)} عضو{f.from || f.to ? " انضموا في الفترة" : ""}
      </p>

      <div className="grid gap-6 lg:grid-cols-2 print:block print:space-y-4">
        <ReportSection title="الأعضاء حسب المركز">
          <StatTable rows={r.centers} head="المركز" />
        </ReportSection>
        <ReportSection title="الأعضاء حسب المنصب الحزبي">
          <StatTable rows={r.positions} head="المنصب" />
        </ReportSection>
        {villages && (
          <ReportSection
            title={`الأعضاء حسب القرية / الوحدة الحزبية — مركز ${villages.center.name}`}
            action={f.centerId === undefined && villages.centers.length > 1 ? <CenterPicker centers={villages.centers} value={villages.center.id} /> : undefined}
          >
            <StatTable rows={villages.rows} head="القرية / الوحدة" />
          </ReportSection>
        )}
        <ReportSection
          title="الأعضاء حسب الأمانة"
          note={`حسب المركز الحزبي للعضو.${limited ? " أمانة أي مركز قد تضم أعضاء من مراكز أخرى، وهؤلاء لا يُحسبون هنا." : ""} الأمانات بدون أعضاء لا تظهر.`}
          wide
        >
          <SecretariatTable rows={r.secretariats.rows} none={r.secretariats.none} />
        </ReportSection>
        <ReportSection title="الأدوار في الأمانات">
          <StatTable rows={r.secretariatRoles} head="الدور" />
        </ReportSection>
        <ReportSection title="الانضمام" note={joinsNote}>
          <StatTable rows={r.joins.rows} head={r.joins.unit === "year" ? "السنة" : "الشهر"} share={false} />
        </ReportSection>
        <ReportSection title="الحالة المهنية">
          <StatTable rows={r.occupations} head="الحالة" />
        </ReportSection>
        <ReportSection title="الفئات العمرية والنوع" note="السن اليوم.">
          <AgeTable rows={r.ages} />
        </ReportSection>
        <ReportSection title="النوع">
          <StatTable rows={r.genders} head="النوع" />
        </ReportSection>
        <ReportSection title="حالة العضوية" wide={!!villages}>
          <StatTable rows={r.status} head="الحالة" />
        </ReportSection>
        <ReportSection title="الفعاليات والحضور" note={`الفعاليات التي أقيمت بالفعل، بدون الملغاة.${limited ? " تشمل فعاليات المحافظة، والحضور من أعضاء النطاق المعروض فقط." : ""}`} wide>
          <ActivityTypeTable rows={r.types} />
        </ReportSection>
        <ReportSection title="أعلى المراكز مشاركة" note="الترتيب حسب نسبة أعضاء المركز الذين حضروا فعالية واحدة على الأقل في الفترة." wide>
          <ParticipationTable rows={r.participation} />
        </ReportSection>
      </div>
    </div>
  );
}
