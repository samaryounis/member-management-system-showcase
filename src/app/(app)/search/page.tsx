import type { Metadata } from "next";
import { Pagination } from "@/components/common/pagination";
import { ExportForm } from "@/components/members/export-form";
import { MembersTable } from "@/components/members/members-table";
import { SearchFilters, type SearchFilterValues } from "@/components/members/search-filters";
import { Card, CardContent } from "@/components/ui/card";
import { formatNumber } from "@/lib/format";
import { canExport, hasPermission } from "@/lib/permissions";
import { defaultSort, FILTER_PARAMS, filtersToParams, hasAnyFilter, listParams, parseMemberListQuery, type SearchParamsInput } from "@/lib/validation/member-filters";
import { requirePermission } from "@/server/auth";
import { nationalIdSearchProblem } from "@/server/members/national-id-search";
import { activityFilterOptions, searchMembers } from "@/server/members/query";
import { memberFormOptions } from "@/server/members/queries";

export const metadata: Metadata = { title: "البحث المتقدم" };

/**
 * Advanced search (SPEC §7): every filter, AND-combined, URL-based state. Results appear only after pressing بحث
 * (the button adds run=1), so opening the page doesn't list the whole scope.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<SearchParamsInput> }) {
  const user = await requirePermission("member.view");
  const sp = await searchParams;
  // "q" (the free-text box) belongs to /members; this form has a box per field.
  const only = (Object.keys(FILTER_PARAMS) as (keyof typeof FILTER_PARAMS)[]).filter((k) => k !== "q");
  const query = parseMemberListQuery(sp, { sort: "name", only });
  const ran = sp.run === "1";

  const [form, activities, result] = await Promise.all([
    memberFormOptions(user),
    activityFilterOptions(user),
    ran ? searchMembers(user, query) : Promise.resolve(null),
  ]);

  const notice = ran ? await nationalIdSearchProblem(user, query.filters) : null; // same search: counted once

  // Values for the form: the parsed (= valid) filters only, so a broken URL shows a clean form.
  const params = filtersToParams(query.filters);
  const values: SearchFilterValues = { ...params, size: String(query.pageSize) };
  const linkParams = { ...params, ...listParams(query, "name"), run: "1" };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-primary">البحث المتقدم</h1>
        <p className="text-sm text-muted-foreground">
          كل الشروط تُطبق معًا. النتائج من الأعضاء في نطاقك فقط. يمكنك حفظ الرابط أو مشاركته للرجوع لنفس البحث.
        </p>
      </div>

      <SearchFilters
        key={JSON.stringify([values, query.sort])} // «مسح الفلاتر» must also reset the selects
        sort={query.sort}
        defaultSort={defaultSort(query.filters, "name")}
        options={{
          centers: form.centers,
          partyUnits: form.partyUnits,
          allowNoCenter: form.allowNoCenter,
          positions: form.positions,
          committees: form.committees,
          committeeCenters: form.committeeCenters,
          committeeRoles: form.committeeRoles,
          originGovernorates: form.originGovernorates,
          originDistricts: form.originDistricts,
          activities,
          canPhone: hasPermission(user, "member.viewPhone"),
          canNationalId: hasPermission(user, "nationalId.search"),
        }}
        values={values}
      />

      {result ? (
        <Card className="shadow-card">
          <CardContent className="space-y-4 p-0 pb-4">
            {canExport(user) && result.total > 0 && <ExportForm params={linkParams} sensitive={user.role === "SUPER_ADMIN"} />}
            <p className="px-4 pt-4 text-sm font-medium" data-result-count={result.total}>
              {result.total === 0
                ? "لا توجد نتائج"
                : `${formatNumber(result.total)} نتيجة${hasAnyFilter(query.filters) ? "" : " (بدون شروط: كل الأعضاء في نطاقك)"}`}
            </p>
            <MembersTable
              rows={result.rows}
              showJoinDate
              showActivities={query.sort === "activities" || !!query.filters.minActivities || !!query.filters.activityId}
              emptyText={notice ?? "لا يوجد أعضاء يطابقون كل الشروط. جرّب تقليل الشروط."}
            />
            <div className="px-4">
              <Pagination basePath="/search" params={linkParams} page={result.page} pageSize={query.pageSize} total={result.total} />
            </div>
          </CardContent>
        </Card>
      ) : (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          حدد الشروط ثم اضغط «بحث».
        </p>
      )}
    </div>
  );
}
