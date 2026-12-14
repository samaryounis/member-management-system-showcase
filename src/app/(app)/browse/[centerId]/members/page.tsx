import type { Metadata } from "next";
import { BrowseGroupView } from "@/components/browse/browse-group";
import type { SearchParamsInput } from "@/lib/validation/member-filters";
import { requirePermission } from "@/server/auth";
import { loadBrowseGroup } from "@/server/browse/page-access";

export const metadata: Metadata = { title: "أعضاء المركز" };

/** Level 2a (SPEC §7A): all members of a center — or of «أمانة المحافظة» (/browse/none/members). */
export default async function CenterMembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ centerId: string }>;
  searchParams: Promise<SearchParamsInput>;
}) {
  const user = await requirePermission("member.view");
  const group = await loadBrowseGroup(user, (await params).centerId);
  return <BrowseGroupView user={user} group={group} sp={await searchParams} />;
}
