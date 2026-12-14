import Link from "next/link";
import { Download, Filter, Printer, X } from "lucide-react";
import { NativeSelect } from "@/components/common/form-field";
import { Pagination } from "@/components/common/pagination";
import { MembersTable } from "@/components/members/members-table";
import { SortSelect } from "@/components/members/sort-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatNumber } from "@/lib/format";
import { OCCUPATION_LABELS, OCCUPATION_STATUSES } from "@/lib/member-labels";
import { canExport, type SessionUser } from "@/lib/permissions";
import {
  defaultSort,
  filtersToParams,
  groupQueryString,
  inGroupFilters,
  listParams,
  type SearchParamsInput,
} from "@/lib/validation/member-filters";
import { groupBasePath, groupFilters, type BrowseGroup } from "@/server/browse/queries";
import { db } from "@/server/db";
import { buildMemberWhere, searchMembers } from "@/server/members/query";
import { Breadcrumb } from "./breadcrumb";

/** Level 2a / Level 3 (SPEC §7A): members of a center or of one village, with in-group filters, print and export. */
export async function BrowseGroupView({ user, group, sp }: { user: SessionUser; group: BrowseGroup; sp: SearchParamsInput }) {
  const { filters, query } = inGroupFilters(sp);
  const fixed = groupFilters(group);
  const [positions, result, groupTotal] = await Promise.all([
    db.partyPosition.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true } }),
    searchMembers(user, { ...query, filters: { ...filters, ...fixed } }),
    Object.keys(filters).length ? buildMemberWhere(user, fixed).then((where) => db.member.count({ where })) : null,
  ]);

  const base = groupBasePath(group);
  const qs = groupQueryString(filters, query.sort);
  const exportQs = new URLSearchParams({
    center: group.centerParam,
    ...(group.village ? { unit: group.village.param } : {}),
    ...filtersToParams(filters),
    sort: query.sort,
  });
  const sortByDefault = defaultSort(filters, "name");
  const listQuery = { ...filtersToParams(filters), ...listParams(query, "name") };
  const filtered = Object.keys(filters).length > 0;
  const title = group.village ? group.village.name : group.centerId === "none" ? group.centerName : `أعضاء مركز ${group.centerName}`;

  const crumbs = [{ label: "المراكز", href: "/browse" }];
  if (group.centerId === "none") crumbs.push({ label: group.centerName, href: base });
  else {
    crumbs.push({ label: group.centerName, href: `/browse/${group.centerParam}` });
    crumbs.push(group.village ? { label: group.village.name, href: base } : { label: "كل الأعضاء", href: base });
  }

  return (
    <div className="space-y-5">
      <Breadcrumb items={crumbs} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary">{title}</h1>
          <p className="text-sm text-muted-foreground" data-result-count={result.total}>
            {filtered
              ? `${formatNumber(result.total)} مطابق من ${formatNumber(groupTotal ?? 0)} عضو`
              : `${formatNumber(result.total)} عضو`}
            {group.village && ` — مركز ${group.centerName}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button asChild variant="outline" size="sm">
            <Link href={`${base}/print${qs}`} prefetch={false}>
              <Printer className="h-4 w-4" aria-hidden />
              طباعة الكشف
            </Link>
          </Button>
          {canExport(user) && (
            <Button asChild variant="outline" size="sm">
              <a href={`/api/browse/export?${exportQs.toString()}`} download data-export-link>
                <Download className="h-4 w-4" aria-hidden />
                تصدير
              </a>
            </Button>
          )}
        </div>
      </div>

      <Card className="shadow-card print:hidden">
        <CardContent className="pt-5">
          <form key={base + JSON.stringify(listQuery)} method="get" action={base} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end" aria-label="تصفية داخل المجموعة">
            <div className="space-y-1 lg:col-span-2">
              <Label htmlFor="name">الاسم</Label>
              <Input id="name" name="name" type="search" defaultValue={filters.name} maxLength={100} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pos">المنصب</Label>
              <NativeSelect id="pos" name="pos" defaultValue={filters.positionId ? String(filters.positionId) : ""}>
                <option value="">الكل</option>
                {positions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="status">الحالة</Label>
              <NativeSelect id="status" name="status" defaultValue={filters.status ?? ""}>
                <option value="">الكل</option>
                <option value="ACTIVE">نشط</option>
                <option value="INACTIVE">غير نشط</option>
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="occ">الحالة المهنية</Label>
              <NativeSelect id="occ" name="occ" defaultValue={filters.occupationStatus ?? ""}>
                <option value="">الكل</option>
                {OCCUPATION_STATUSES.map((o) => (
                  <option key={o} value={o}>
                    {OCCUPATION_LABELS[o]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sort">الترتيب</Label>
              <SortSelect sort={query.sort} defaultSort={sortByDefault} />
            </div>
            <div className="flex gap-2 lg:col-span-6 lg:justify-end">
              <Button type="submit" size="sm">
                <Filter className="h-4 w-4" aria-hidden />
                تصفية
              </Button>
              {(filtered || query.sort !== sortByDefault) && (
                <Button asChild variant="outline" size="sm">
                  <Link href={base}>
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
          <MembersTable
            rows={result.rows}
            hide={{ center: true, unit: !!group.village || group.centerId === "none" }}
            showJoinDate={query.sort.startsWith("joinDate")}
            showActivities={query.sort === "activities"}
            emptyText={filtered ? "لا يوجد أعضاء مطابقون في هذه المجموعة." : "لا يوجد أعضاء في هذه المجموعة."}
          />
          <div className="px-4">
            <Pagination
              basePath={base}
              params={listQuery}
              page={result.page}
              pageSize={query.pageSize}
              total={result.total}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
