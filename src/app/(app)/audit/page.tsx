import type { Metadata } from "next";
import Link from "next/link";
import { Filter, X } from "lucide-react";
import { Pagination, parsePage } from "@/components/common/pagination";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { auditActionLabel, auditDetailPairs } from "@/lib/audit-labels";
import { parseIsoDate } from "@/lib/dates";
import { formatDateTime, formatNumber } from "@/lib/format";
import { firstValue } from "@/lib/url-values";
import { AUDIT_PAGE_SIZE, auditFilterOptions, listAudit, type AuditFilters } from "@/server/audit-query";
import { requirePermission } from "@/server/auth";

export const metadata: Metadata = { title: "سجل العمليات" };

type Search = Partial<Record<"action" | "userId" | "from" | "to" | "page", string | string[]>>;

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

/** Full audit log (SPEC §11). Super Admin only. Filters live in the URL (plain GET form). */
export default async function AuditPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requirePermission("audit.view");
  const raw = await searchParams;
  const sp = { action: firstValue(raw.action), userId: firstValue(raw.userId), from: firstValue(raw.from), to: firstValue(raw.to) };
  const options = await auditFilterOptions();

  // Only accept values that exist / parse — anything else is ignored rather than passed to the query.
  const filters: AuditFilters = {
    action: sp.action && options.actions.includes(sp.action) ? sp.action : undefined,
    userId: sp.userId === "none" || options.users.some((u) => u.id === sp.userId) ? sp.userId : undefined,
    from: parseIsoDate(sp.from) ? sp.from : undefined,
    to: parseIsoDate(sp.to) ? sp.to : undefined,
  };
  const { total, rows, page } = await listAudit(filters, parsePage(firstValue(raw.page)));
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-primary">سجل العمليات</h1>
        <p className="text-sm text-muted-foreground">كل العمليات الحساسة في النظام. لا يحتوي السجل على بيانات شخصية للأعضاء.</p>
      </div>

      <Card className="shadow-card">
        <CardContent className="pt-6">
          <form method="get" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
            <div className="space-y-1">
              <Label htmlFor="action">العملية</Label>
              <select id="action" name="action" defaultValue={filters.action ?? ""} className={selectClass}>
                <option value="">الكل</option>
                {options.actions.map((a) => (
                  <option key={a} value={a}>
                    {auditActionLabel(a)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="userId">المستخدم</Label>
              <select id="userId" name="userId" defaultValue={filters.userId ?? ""} className={selectClass}>
                <option value="">الكل</option>
                <option value="none">بدون مستخدم (محاولات دخول)</option>
                {options.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.username})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="from">من تاريخ</Label>
              <Input id="from" name="from" type="date" defaultValue={filters.from} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="to">إلى تاريخ</Label>
              <Input id="to" name="to" type="date" defaultValue={filters.to} />
            </div>
            <div className="flex gap-2">
              <Button type="submit" className="flex-1">
                <Filter className="h-4 w-4" aria-hidden />
                تصفية
              </Button>
              {hasFilters && (
                <Button asChild variant="outline" size="icon" aria-label="مسح الفلاتر">
                  <Link href="/audit">
                    <X className="h-4 w-4" />
                  </Link>
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardContent className="space-y-4 p-0 pb-4">
          <Table className="min-w-[900px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-40">الوقت</TableHead>
                  <TableHead>المستخدم</TableHead>
                  <TableHead>العملية</TableHead>
                  <TableHead>الوصف</TableHead>
                  <TableHead>تفاصيل</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                      لا توجد عمليات مطابقة.
                    </TableCell>
                  </TableRow>
                )}
                {rows.map((r) => (
                  <TableRow key={String(r.id)} data-audit-row>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatDateTime(r.createdAt)}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{r.actor ? r.actor.fullName : <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm font-medium">{auditActionLabel(r.action)}</TableCell>
                    <TableCell className="min-w-56 text-sm">{r.summary}</TableCell>
                    <TableCell className="min-w-48 text-xs text-muted-foreground">
                      {auditDetailPairs(r.details).map(([k, v]) => (
                        <span key={k} className="me-3 inline-block">
                          {k}: {v}
                        </span>
                      ))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
          </Table>
          <div className="px-4">
            <Pagination basePath="/audit" params={{ ...filters }} page={page} pageSize={AUDIT_PAGE_SIZE} total={total} />
          </div>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">إجمالي السجلات المطابقة: {formatNumber(total)}</p>
    </div>
  );
}
