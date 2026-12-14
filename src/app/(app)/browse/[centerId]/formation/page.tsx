import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormationView } from "@/components/formation/formation-view";
import { requirePermission } from "@/server/auth";
import { loadBrowseGroup } from "@/server/browse/page-access";
import { getFormation } from "@/server/formation/queries";
import { withRecordAccess } from "@/server/page-access";

export const metadata: Metadata = { title: "تشكيل الأمانة" };

/** «تشكيل أمانة مركز …» (SPEC §7B): any center in the user's scope; unknown → 404, out of scope → /forbidden. */
export default async function CenterFormationPage({ params }: { params: Promise<{ centerId: string }> }) {
  const user = await requirePermission("member.view");
  const group = await loadBrowseGroup(user, (await params).centerId);
  if (group.centerId === "none") redirect("/browse/governorate/formation"); // the governorate level has its own page
  const formation = await withRecordAccess(getFormation(user, { kind: "center", centerId: group.centerId, centerName: group.centerName }));
  return (
    <FormationView
      formation={formation}
      crumbs={[{ label: "المراكز", href: "/browse" }, { label: group.centerName, href: `/browse/${group.centerId}` }, { label: "تشكيل الأمانة" }]}
      printHref={`/browse/${group.centerId}/formation/print`}
    />
  );
}
