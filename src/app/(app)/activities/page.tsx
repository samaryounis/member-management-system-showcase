import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus, Filter, X } from "lucide-react";
import { FormField, NativeSelect } from "@/components/common/form-field";
import { Pagination, parsePage } from "@/components/common/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toIsoDate, todayInCairo } from "@/lib/dates";
import { formatDate, formatNumber } from "@/lib/format";
import { ACTIVITY_TYPE_LABELS, GOVERNORATE_WIDE_LABEL } from "@/lib/member-labels";
import { hasPermission, seesAllCenters } from "@/lib/permissions";
import { ACTIVITY_TYPES, activityFiltersToParams, parseActivityFilters } from "@/lib/validation/activity";
import type { SearchParamsInput } from "@/lib/validation/member-filters";
import { ACTIVITY_PAGE_SIZE, activityCenterOptions, listActivities } from "@/server/activities/queries";
import { requirePermission } from "@/server/auth";

export const metadata: Metadata = { title: "الفعاليات والمؤتمرات" };

/** Activities of the user's centers + governorate-wide ones, newest first (SPEC §8). */
export default async function ActivitiesPage({ searchParams }: { searchParams: Promise<SearchParamsInput> }) {
  const user = await requirePermission("activity.view");
  const sp = await searchParams;
  const filters = parseActivityFilters(sp);
  const params = activityFiltersToParams(filters);
  const filtered = Object.keys(params).length > 0;
  const [{ centers }, { total, rows, page }] = await Promise.all([
    activityCenterOptions(user),
    listActivities(user, filters, parsePage(typeof sp.page === "string" ? sp.page : undefined)),
  ]);
  const today = todayInCairo();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary">الفعاليات والمؤتمرات</h1>
          <p className="text-sm text-muted-foreground" data-result-count={total}>
            {formatNumber(total)} فعالية{filtered ? " مطابقة" : ""}
            {!seesAllCenters(user) && " — أعداد الحضور من أعضاء نطاقك فقط"}
          </p>
        </div>
        {hasPermission(user, "activity.manage") && (
          <Button asChild>
            <Link href="/activities/new">
              <CalendarPlus className="h-4 w-4" aria-hidden />
              إضافة فعالية
            </Link>
          </Button>
        )}
      </div>

      <Card className="shadow-card">
        <CardContent className="pt-6">
          <form key={JSON.stringify(params)} method="get" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
            <FormField id="type" label="النوع">
              <NativeSelect id="type" name="type" defaultValue={filters.type ?? ""}>
                <option value="">كل الأنواع</option>
                {ACTIVITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACTIVITY_TYPE_LABELS[t]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="center" label="المركز">
              <NativeSelect id="center" name="center" defaultValue={filters.centerId === undefined ? "" : String(filters.centerId)}>
                <option value="">الكل</option>
                <option value="none">{GOVERNORATE_WIDE_LABEL}</option>
                {centers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="from" label="من تاريخ">
              <Input id="from" name="from" type="date" defaultValue={filters.from ? toIsoDate(filters.from) : ""} />
            </FormField>
            <FormField id="to" label="إلى تاريخ">
              <Input id="to" name="to" type="date" defaultValue={filters.to ? toIsoDate(filters.to) : ""} />
            </FormField>
            <div className="flex gap-2">
              <Button type="submit">
                <Filter className="h-4 w-4" aria-hidden />
                عرض
              </Button>
              {filtered && (
                <Button asChild variant="outline">
                  <Link href="/activities">
                    <X className="h-4 w-4" aria-hidden />
                    مسح
                  </Link>
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardContent className="space-y-4 p-0 pb-4">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-36">التاريخ</TableHead>
                <TableHead>العنوان</TableHead>
                <TableHead className="w-32">النوع</TableHead>
                <TableHead className="w-40">المركز</TableHead>
                <TableHead className="w-44">المكان</TableHead>
                <TableHead className="w-24 text-center">الحضور</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                    لا توجد فعاليات{filtered ? " مطابقة" : " بعد"}.
                  </TableCell>
                </TableRow>
              )}
              {rows.map((a) => (
                <TableRow key={a.id} data-activity-row>
                  <TableCell className="whitespace-nowrap">{formatDate(a.date)}</TableCell>
                  <TableCell className="font-medium">
                    <Link href={`/activities/${a.id}`} className="text-primary hover:underline">
                      {a.title}
                    </Link>
                    {a.cancelledAt && (
                      <Badge variant="neutral" className="ms-2">
                        ملغاة
                      </Badge>
                    )}
                    {!a.cancelledAt && a.date > today && (
                      <Badge variant="warning" className="ms-2">
                        قادمة
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{ACTIVITY_TYPE_LABELS[a.type]}</TableCell>
                  <TableCell className="whitespace-nowrap">{a.center ?? GOVERNORATE_WIDE_LABEL}</TableCell>
                  <TableCell className="text-muted-foreground">{a.place ?? "—"}</TableCell>
                  <TableCell className="text-center">{formatNumber(a.attendees)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="px-4">
            <Pagination basePath="/activities" params={params} page={page} pageSize={ACTIVITY_PAGE_SIZE} total={total} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
