import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormationPrint } from "@/components/formation/formation-print";
import { formationPrintOptions, type FormationPrintParams } from "@/lib/formation";
import { seesAllCenters } from "@/lib/permissions";
import { requirePermission } from "@/server/auth";
import { getFormation } from "@/server/formation/queries";
import { withRecordAccess } from "@/server/page-access";

export const metadata: Metadata = { title: "طباعة تشكيل أمانة المحافظة" };

/** Print view of the governorate formation (SPEC §7B); Super Admin and all-centers users only. */
export default async function GovernorateFormationPrintPage({ searchParams }: { searchParams: Promise<FormationPrintParams> }) {
  const user = await requirePermission("member.view");
  if (!seesAllCenters(user)) redirect("/forbidden");
  const opts = formationPrintOptions(await searchParams);
  const formation = await withRecordAccess(getFormation(user, { kind: "governorate" }, { fullNationalIds: opts.fullId }));
  return <FormationPrint user={user} formation={formation} backHref="/browse/governorate/formation" hideEmpty={opts.hideEmpty} />;
}
