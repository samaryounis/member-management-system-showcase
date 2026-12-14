import type { Metadata } from "next";
import Link from "next/link";
import { Filter } from "lucide-react";
import { NativeSelect } from "@/components/common/form-field";
import { Pagination, parsePage } from "@/components/common/pagination";
import { HandleCorrectionDialog } from "@/components/members/correction-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { CORRECTION_STATUS_LABELS, CORRECTION_STATUSES, NO_CENTER_LABEL, type CorrectionStatus } from "@/lib/member-labels";
import { requirePermission } from "@/server/auth";
import { CORRECTION_PAGE_SIZE, listCorrections } from "@/server/corrections/service";
import { memberFormOptions } from "@/server/members/queries";

export const metadata: Metadata = { title: "طلبات تصحيح البيانات" };

type Search = { status?: string; center?: string; page?: string };

/** SPEC §6B: requests in the user's scope, default OPEN, newest first. */
export default async function CorrectionsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requirePermission("correction.handle");
  const sp = await searchParams;
  const { centers } = await memberFormOptions(user);
  const status: CorrectionStatus | "ALL" =
    sp.status === "ALL" ? "ALL" : (CORRECTION_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as CorrectionStatus) : "OPEN";
  const centerId = centers.find((c) => String(c.id) === sp.center)?.id;
  const { total, rows, page } = await listCorrections(user, { status, centerId }, parsePage(sp.page));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-primary">طلبات تصحيح البيانات</h1>
        <p className="text-sm text-muted-foreground">
          طلبات الأعضاء لتصحيح بياناتهم (القانون ١٥١ لسنة ٢٠٢٠). نفّذ التصحيح من صفحة تعديل العضو ثم سجّل القرار هنا.
        </p>
      </div>

      <Card className="shadow-card">
        <CardContent className="pt-6">
          <form method="get" className="flex flex-wrap items-end gap-4">
            <div className="w-44 space-y-1">
              <Label htmlFor="status">الحالة</Label>
              <NativeSelect id="status" name="status" defaultValue={status}>
                {CORRECTION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {CORRECTION_STATUS_LABELS[s]}
                  </option>
                ))}
                <option value="ALL">الكل</option>
              </NativeSelect>
            </div>
            <div className="w-44 space-y-1">
              <Label htmlFor="center">المركز</Label>
              <NativeSelect id="center" name="center" defaultValue={centerId ? String(centerId) : ""}>
                <option value="">كل المراكز</option>
                {centers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button type="submit">
              <Filter className="h-4 w-4" aria-hidden />
              عرض
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardContent className="space-y-4 p-0 pb-4">
          <Table className="min-w-[960px]">
              <TableHeader>
                <TableRow>
                  <TableHead>العضو</TableHead>
                  <TableHead>المركز</TableHead>
                  <TableHead>تاريخ الطلب</TableHead>
                  <TableHead className="min-w-64">الوصف</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead>القرار</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                      لا توجد طلبات.
                    </TableCell>
                  </TableRow>
                )}
                {rows.map((r) => (
                  <TableRow key={r.id} data-correction-row>
                    <TableCell className="whitespace-nowrap">
                      <Link href={`/members/${r.member.id}`} className="font-medium text-primary hover:underline">
                        {r.member.fullName}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        <span dir="ltr" className="font-mono">
                          {r.member.partyCode}
                        </span>
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{r.member.center?.name ?? NO_CENTER_LABEL}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {formatDateTime(r.requestedAt)}
                      <p className="text-xs">{r.requestedBy.fullName}</p>
                    </TableCell>
                    <TableCell className="text-sm">
                      <p className="line-clamp-3 whitespace-pre-line" title={r.description}>
                        {r.description}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant={r.status === "OPEN" ? "destructive" : r.status === "DONE" ? "success" : "neutral"}>
                        {CORRECTION_STATUS_LABELS[r.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="min-w-44 max-w-64 text-sm">
                      {r.status === "OPEN" ? (
                        <HandleCorrectionDialog requestId={r.id} partyCode={r.member.partyCode} />
                      ) : (
                        <div className="text-xs text-muted-foreground">
                          <p>{r.handledBy?.fullName}</p>
                          <p>{formatDateTime(r.handledAt)}</p>
                          {r.handlingNote && <p className="mt-1 text-foreground">{r.handlingNote}</p>}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
          </Table>
          <div className="px-4">
            <Pagination
              basePath="/corrections"
              params={{ status: status === "OPEN" ? undefined : status, center: centerId ? String(centerId) : undefined }}
              page={page}
              pageSize={CORRECTION_PAGE_SIZE}
              total={total}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
