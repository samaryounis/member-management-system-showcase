import Link from "next/link";
import { BrandLogo } from "@/components/common/brand-logo";
import { PrintButton } from "@/components/common/print-button";
import { Button } from "@/components/ui/button";
import { GOVERNORATE_NAME, PARTY_NAME } from "@/lib/constants";
import { formatDateTime, formatNumber } from "@/lib/format";
import { OCCUPATION_LABELS, STATUS_LABELS } from "@/lib/member-labels";
import type { SessionUser } from "@/lib/permissions";
import { groupQueryString, inGroupFilters, type SearchParamsInput } from "@/lib/validation/member-filters";
import { groupBasePath, groupFilters, type BrowseGroup } from "@/server/browse/queries";
import { db } from "@/server/db";
import { listAllMembers, LIST_ALL_CAP } from "@/server/members/query";

/**
 * "طباعة الكشف" (SPEC §7A): the current group with its in-group filters, as an A4 list — code, name, village, position.
 * Never national ID or phone.
 */
export async function BrowsePrintList({ user, group, sp }: { user: SessionUser; group: BrowseGroup; sp: SearchParamsInput }) {
  const { filters, query } = inGroupFilters(sp);
  const [{ rows, total, truncated }, position] = await Promise.all([
    listAllMembers(user, { ...filters, ...groupFilters(group) }, query.sort),
    filters.positionId ? db.partyPosition.findUnique({ where: { id: filters.positionId }, select: { name: true } }) : null,
  ]);
  const groupName = group.village
    ? `${group.village.name} — مركز ${group.centerName}`
    : group.centerId === "none"
      ? group.centerName
      : `مركز ${group.centerName}`;
  const conditions = [
    filters.name && "بالاسم",
    position && `المنصب: ${position.name}`,
    filters.status && `الحالة: ${STATUS_LABELS[filters.status]}`,
    filters.occupationStatus && `الحالة المهنية: ${OCCUPATION_LABELS[filters.occupationStatus]}`,
  ].filter(Boolean);
  const showUnit = !group.village && group.centerId !== "none";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 print:hidden">
        <PrintButton />
        <Button asChild variant="outline">
          <Link href={`${groupBasePath(group)}${groupQueryString(filters, query.sort)}`}>العودة للقائمة</Link>
        </Button>
      </div>

      <article className="theme-light mx-auto max-w-[210mm] bg-white p-6 text-black shadow-card print:max-w-none print:p-0 print:shadow-none" data-print-list>
        <header className="mb-4 flex items-center gap-4 border-b-2 border-primary pb-3">
          <BrandLogo height={56} />
          <div className="flex-1">
            <p className="text-base font-bold">{PARTY_NAME}</p>
            <p className="text-xs">أمانة محافظة {GOVERNORATE_NAME} — أمانة العضوية</p>
          </div>
          <div className="text-left text-xs">
            <p>{formatDateTime(new Date())}</p>
            <p>طبع بواسطة: {user.fullName}</p>
          </div>
        </header>
        <h1 className="text-center text-lg font-bold">كشف أعضاء {groupName}</h1>
        <p className="mb-3 text-center text-xs">
          عدد الأعضاء: {formatNumber(total)}
          {conditions.length > 0 && ` — مصفّى: ${conditions.join("، ")}`}
          {truncated && ` — يعرض أول ${formatNumber(LIST_ALL_CAP)} فقط`}
        </p>

        <table className="w-full border-collapse text-[11px] leading-snug">
          <thead>
            <tr className="bg-neutral-100">
              <th className="w-8 border border-neutral-400 p-1">م</th>
              <th className="w-16 border border-neutral-400 p-1">كود الحزب</th>
              <th className="border border-neutral-400 p-1 text-start">الاسم</th>
              {showUnit && <th className="w-32 border border-neutral-400 p-1 text-start">القرية / الوحدة</th>}
              <th className="w-28 border border-neutral-400 p-1 text-start">المنصب</th>
              <th className="w-14 border border-neutral-400 p-1">الحالة</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m, i) => (
              <tr key={m.id} className="break-inside-avoid" data-print-row>
                <td className="border border-neutral-400 p-1 text-center tabular-nums">{formatNumber(i + 1)}</td>
                <td className="border border-neutral-400 p-1 text-center font-mono" dir="ltr">
                  {m.partyCode ?? ""}
                </td>
                <td className="border border-neutral-400 p-1">{m.fullName}</td>
                {showUnit && <td className="border border-neutral-400 p-1">{m.partyUnit ?? ""}</td>}
                <td className="border border-neutral-400 p-1">{m.position}</td>
                <td className="border border-neutral-400 p-1 text-center">{STATUS_LABELS[m.status]}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={showUnit ? 6 : 5} className="border border-neutral-400 p-4 text-center">
                  لا يوجد أعضاء.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="mt-3 text-center text-[10px] text-neutral-500">مستند داخلي سري — لا يحتوي على أرقام قومية أو أرقام هواتف</p>
      </article>
    </div>
  );
}
