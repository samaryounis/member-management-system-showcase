import type { Metadata } from "next";
import { BrowseGroupView } from "@/components/browse/browse-group";
import type { SearchParamsInput } from "@/lib/validation/member-filters";
import { requirePermission } from "@/server/auth";
import { loadBrowseGroup } from "@/server/browse/page-access";

export const metadata: Metadata = { title: "أعضاء القرية" };

/** Level 3 (SPEC §7A): members of one village (party unit) — or of "بدون قرية محددة" (villageId = none). */
export default async function VillageMembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ centerId: string; villageId: string }>;
  searchParams: Promise<SearchParamsInput>;
}) {
  const user = await requirePermission("member.view");
  const { centerId, villageId } = await params;
  const group = await loadBrowseGroup(user, centerId, villageId);
  return <BrowseGroupView user={user} group={group} sp={await searchParams} />;
}
