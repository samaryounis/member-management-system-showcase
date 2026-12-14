import type { Metadata } from "next";
import Link from "next/link";
import { Filter, Pencil, X } from "lucide-react";
import { ActivityStatusButtons } from "@/components/activities/activity-status-buttons";
import { AttendeeRoleSelect } from "@/components/activities/attendee-role-select";
import { AddAttendeeDialog } from "@/components/activities/add-attendee-dialog";
import { BulkAttendeesDialog } from "@/components/activities/bulk-attendees-dialog";
import { RemoveAttendeeButton } from "@/components/activities/remove-attendee-button";
import { Breadcrumb } from "@/components/browse/breadcrumb";
import { NativeSelect } from "@/components/common/form-field";
import { Pagination, parsePage } from "@/components/common/pagination";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { ACTIVITY_TYPE_LABELS, GOVERNORATE_WIDE_LABEL, NO_CENTER_LABEL, PARTICIPATION_LABELS } from "@/lib/member-labels";
import { seesAllCenters } from "@/lib/permissions";
import { parseAttendeeFilters, PARTICIPATION_ROLES } from "@/lib/validation/activity";
import type { SearchParamsInput } from "@/lib/validation/member-filters";
import { ATTENDEE_PAGE_SIZE, getActivity, listAttendees } from "@/server/activities/queries";
import { requirePermission } from "@/server/auth";
import { withRecordAccess } from "@/server/page-access";

export const metadata: Metadata = { title: "بيانات الفعالية" };

/** Activity details + attendees in the user's scope (SPEC §8). */
export default async function ActivityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParamsInput> }) {
  const user = await requirePermission("activity.view");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const a = await withRecordAccess(getActivity(user, id));
  const filters = parseAttendeeFilters(sp);
  const filtered = Object.keys(filters).length > 0;
  const list = await listAttendees(user, id, filters, parsePage(typeof sp.page === "string" ? sp.page : undefined));
  const base = `/activities/${a.id}`;
  const details: [string, string][] = [
    ["النوع", ACTIVITY_TYPE_LABELS[a.type] ?? a.type],
    ["التاريخ", formatDate(a.date)],
    ["المركز", a.center ?? GOVERNORATE_WIDE_LABEL],
    ["المكان", a.place ?? "—"],
    ["أضافها", a.createdBy],
    ["تاريخ الإضافة", formatDateTime(a.createdAt)],
  ];

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ label: "الفعاليات والمؤتمرات", href: "/activities" }, { label: a.title }]} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="min-w-0 text-2xl [overflow-wrap:anywhere] font-bold text-primary">{a.title}</h1>
          {a.cancelled && <Badge variant="neutral">ملغاة</Badge>}
        </div>
        {a.canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={`${base}/edit`}>
                <Pencil className="h-4 w-4" aria-hidden />
                تعديل الفعالية
              </Link>
            </Button>
            <ActivityStatusButtons id={a.id} cancelled={a.cancelled} canDelete={a.canDelete} />
          </div>
        )}
      </div>

      <Card className="shadow-card">
        <CardContent className="space-y-4 pt-6">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {details.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="min-w-0 font-medium [overflow-wrap:anywhere]">{v}</dd>
              </div>
            ))}
          </dl>
          {a.description && (
            <div>
              <p className="text-xs text-muted-foreground">الوصف</p>
              <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{a.description}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base" data-attendee-total={a.attendeeTotal}>
                الحضور ({formatNumber(a.attendeeTotal)})
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                {PARTICIPATION_ROLES.map((r) => `${PARTICIPATION_LABELS[r]}: ${formatNumber(a.byRole[r])}`).join(" · ")}
                {!seesAllCenters(user) && " — أعضاء نطاقك فقط"}
              </p>
            </div>
            {a.canRecord &&
              (a.attendanceBlock ? (
                <p className="rounded-md bg-brand-gold-soft px-3 py-2 text-sm text-brand-gold-text" data-attendance-block>
                  {a.attendanceBlock}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <AddAttendeeDialog activityId={a.id} />
                  <BulkAttendeesDialog activityId={a.id} />
                </div>
              ))}
          </div>
          {(a.attendeeTotal > 0 || filtered) && (
            <form key={JSON.stringify(filters)} method="get" action={base} className="flex flex-wrap items-center gap-2">
              <Input name="q" type="search" defaultValue={filters.q} maxLength={100} aria-label="بحث في الحضور" placeholder="بحث في الحضور: الاسم أو الكود" className="w-64" />
              <NativeSelect name="role" defaultValue={filters.role ?? ""} aria-label="الدور" className="w-36">
                <option value="">كل الأدوار</option>
                {PARTICIPATION_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {PARTICIPATION_LABELS[r]}
                  </option>
                ))}
              </NativeSelect>
              <Button type="submit" variant="outline" size="sm" className="h-9">
                <Filter className="h-4 w-4" aria-hidden />
                تصفية
              </Button>
              {filtered && (
                <Button asChild variant="ghost" size="sm" className="h-9">
                  <Link href={base}>
                    <X className="h-4 w-4" aria-hidden />
                    مسح
                  </Link>
                </Button>
              )}
            </form>
          )}
        </CardHeader>
        <CardContent className="space-y-4 p-0 pb-4">
          <Table className="min-w-[720px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-14">
                  <span className="sr-only">الصورة</span>
                </TableHead>
                <TableHead className="w-24">كود الحزب</TableHead>
                <TableHead>الاسم</TableHead>
                <TableHead className="w-36">المركز</TableHead>
                <TableHead className="w-36">المنصب</TableHead>
                <TableHead className="w-28">الدور</TableHead>
                {a.canRecord && (
                  <TableHead className="w-16">
                    <span className="sr-only">حذف</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={a.canRecord ? 7 : 6} className="py-10 text-center text-muted-foreground">
                    {filtered ? "لا يوجد حضور مطابق." : "لم يُسجل حضور بعد."}
                  </TableCell>
                </TableRow>
              )}
              {list.rows.map((m) => (
                <TableRow key={m.memberId} data-attendee-row={m.memberId}>
                  <TableCell className="py-2">
                    <MemberAvatar memberId={m.memberId} name={m.fullName} hasPhoto={m.hasPhoto} size="thumb" className="h-9 w-9 text-xs [&_span]:text-xs" />
                  </TableCell>
                  <TableCell>
                    <span dir="ltr" className="font-mono">
                      {m.partyCode ?? "—"}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-medium">
                    <Link href={`/members/${m.memberId}`} className="text-primary hover:underline">
                      {m.fullName}
                    </Link>
                    {m.inactive && (
                      <Badge variant="neutral" className="ms-2">
                        غير نشط
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{m.center ?? NO_CENTER_LABEL}</TableCell>
                  <TableCell className="whitespace-nowrap">{m.position}</TableCell>
                  <TableCell className={a.canRecord ? "py-2" : "whitespace-nowrap"}>
                    {a.canRecord ? <AttendeeRoleSelect activityId={a.id} memberId={m.memberId} name={m.fullName} role={m.role} /> : PARTICIPATION_LABELS[m.role]}
                  </TableCell>
                  {a.canRecord && (
                    <TableCell className="py-2">
                      <RemoveAttendeeButton activityId={a.id} memberId={m.memberId} name={m.fullName} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="px-4">
            <Pagination basePath={base} params={{ q: filters.q, role: filters.role }} page={list.page} pageSize={ATTENDEE_PAGE_SIZE} total={list.total} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
