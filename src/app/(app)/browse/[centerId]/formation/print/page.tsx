import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormationPrint } from "@/components/formation/formation-print";
import { formationPrintOptions, type FormationPrintParams } from "@/lib/formation";
import { requirePermission } from "@/server/auth";
import { loadBrowseGroup } from "@/server/browse/page-access";
import { getFormation } from "@/server/formation/queries";
import { withRecordAccess } from "@/server/page-access";

export const metadata: Metadata = { title: "طباعة تشكيل الأمانة" };

/** Print view of a center's formation (SPEC §7B); same access as the page. */
export default async function CenterFormationPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ centerId: string }>;
  searchParams: Promise<FormationPrintParams>;
}) {
  const user = await requirePermission("member.view");
  const group = await loadBrowseGroup(user, (await params).centerId);
  if (group.centerId === "none") redirect("/browse/governorate/formation/print");
  const opts = formationPrintOptions(await searchParams);
  const level = { kind: "center" as const, centerId: group.centerId, centerName: group.centerName };
  const formation = await withRecordAccess(getFormation(user, level, { fullNationalIds: opts.fullId }));
  return <FormationPrint user={user} formation={formation} backHref={`/browse/${group.centerId}/formation`} hideEmpty={opts.hideEmpty} />;
}
