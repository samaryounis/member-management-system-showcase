import type { Metadata } from "next";
import { BrowsePrintList } from "@/components/browse/browse-print";
import type { SearchParamsInput } from "@/lib/validation/member-filters";
import { requirePermission } from "@/server/auth";
import { loadBrowseGroup } from "@/server/browse/page-access";

export const metadata: Metadata = { title: "كشف أعضاء القرية" };

export default async function VillagePrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ centerId: string; villageId: string }>;
  searchParams: Promise<SearchParamsInput>;
}) {
  const user = await requirePermission("member.view");
  const { centerId, villageId } = await params;
  const group = await loadBrowseGroup(user, centerId, villageId);
  return <BrowsePrintList user={user} group={group} sp={await searchParams} />;
}
