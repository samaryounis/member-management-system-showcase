import type { Metadata } from "next";
import Link from "next/link";
import { Filter, UserPlus, X } from "lucide-react";
import { NativeSelect } from "@/components/common/form-field";
import { Pagination } from "@/components/common/pagination";
import { MembersTable } from "@/components/members/members-table";
import { SortSelect } from "@/components/members/sort-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatNumber } from "@/lib/format";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import { hasPermission } from "@/lib/permissions";
import { searchBoxLabel } from "@/lib/search";
import {
  defaultSort,
  filtersToParams,
  hasAnyFilter,
  listParams,
  parseMemberListQuery,
  type SearchParamsInput,
} from "@/lib/validation/member-filters";
import { requirePermission } from "@/server/auth";
import { nationalIdSearchProblem } from "@/server/members/national-id-search";
import { searchMembers } from "@/server/members/query";
import { memberFormOptions } from "@/server/members/queries";

export const metadata: Metadata = { title: "الأعضاء" };

/**
 * Scoped member list with the basic filters (plan Phase 7): one text box (name / code / phone / national ID, detected
 * like the quick search), center, position, status, and sorting. The full filter set is on /search.
 */
export default async function MembersPage({ searchParams }: { searchParams: Promise<SearchParamsInput> }) {
  const user = await requirePermission("member.view");
  const parsed = parseMemberListQuery(await searchParams, { only: ["q", "centerId", "positionId", "status"] }); // the basic filters
  const { filters } = parsed;
  const { q, centerId, positionId, status } = filters;
  const sortByDefault = defaultSort(filters, "newest");
  const options = await memberFormOptions(user);
  const { total, rows, page } = await searchMembers(user, parsed);
  const notice = await nationalIdSearchProblem(user, filters); // same search: counted once
  const filtered = hasAnyFilter(filters);
  const params = { ...filtersToParams(filters), ...listParams(parsed, "newest") };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary">الأعضاء</h1>
          <p className="text-sm text-muted-foreground" data-result-count={total}>
            {formatNumber(total)} عضو {filtered ? "مطابق" : "في نطاقك"}
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/search">بحث متقدم</Link>
          </Button>
          {hasPermission(user, "member.write") && (
            <Button asChild>
              <Link href="/members/new">
                <UserPlus className="h-4 w-4" aria-hidden />
                إضافة عضو
              </Link>
            </Button>
          )}
        </div>
      </div>

      <Card className="shadow-card">
        <CardContent className="pt-6">
          {/* key: «مسح الفلاتر» and other links must also reset the selects, which keep their value otherwise */}
          <form key={JSON.stringify(params)} method="get" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
            <div className="space-y-1 lg:col-span-2">
              <Label htmlFor="q">{searchBoxLabel(hasPermission(user, "member.viewPhone"), hasPermission(user, "nationalId.search"))}</Label>
              <Input id="q" name="q" type="search" defaultValue={q} maxLength={100} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="center">المركز</Label>
              <NativeSelect id="center" name="center" defaultValue={centerId === undefined ? "" : String(centerId)}>
                <option value="">كل المراكز</option>
                {options.allowNoCenter && <option value="none">{NO_CENTER_LABEL} (بدون مركز)</option>}
                {options.centers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pos">المنصب</Label>
              <NativeSelect id="pos" name="pos" defaultValue={positionId ? String(positionId) : ""}>
                <option value="">كل المناصب</option>
                {options.positions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="status">الحالة</Label>
              <NativeSelect id="status" name="status" defaultValue={status ?? ""}>
                <option value="">الكل</option>
                <option value="ACTIVE">نشط</option>
                <option value="INACTIVE">غير نشط</option>
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sort">الترتيب</Label>
              <SortSelect sort={parsed.sort} defaultSort={sortByDefault} />
            </div>
            <div className="flex gap-2 lg:col-span-6 lg:justify-end">
              <Button type="submit">
                <Filter className="h-4 w-4" aria-hidden />
                عرض
              </Button>
              {(filtered || parsed.sort !== sortByDefault) && (
                <Button asChild variant="outline">
                  <Link href="/members">
                    <X className="h-4 w-4" aria-hidden />
                    مسح الفلاتر
                  </Link>
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardContent className="space-y-4 p-0 pb-4">
          <MembersTable rows={rows} emptyText={notice ?? undefined} showJoinDate={parsed.sort.startsWith("joinDate")} showActivities={parsed.sort === "activities"} />
          <div className="px-4">
            <Pagination basePath="/members" params={params} page={page} pageSize={parsed.pageSize} total={total} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
