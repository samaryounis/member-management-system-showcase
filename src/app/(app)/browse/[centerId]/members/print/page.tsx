import type { Metadata } from "next";
import { BrowsePrintList } from "@/components/browse/browse-print";
import type { SearchParamsInput } from "@/lib/validation/member-filters";
import { requirePermission } from "@/server/auth";
import { loadBrowseGroup } from "@/server/browse/page-access";

export const metadata: Metadata = { title: "كشف أعضاء المركز" };

export default async function CenterPrintPage({ params, searchParams }: { params: Promise<{ centerId: string }>; searchParams: Promise<SearchParamsInput> }) {
  const user = await requirePermission("member.view");
  const group = await loadBrowseGroup(user, (await params).centerId);
  return <BrowsePrintList user={user} group={group} sp={await searchParams} />;
}
