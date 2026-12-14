import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormationView } from "@/components/formation/formation-view";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import { seesAllCenters } from "@/lib/permissions";
import { requirePermission } from "@/server/auth";
import { getFormation } from "@/server/formation/queries";
import { withRecordAccess } from "@/server/page-access";

export const metadata: Metadata = { title: "تشكيل أمانة المحافظة" };

/** «تشكيل أمانة المحافظة» (SPEC §7B): the secretariats at the governorate level; Super Admin and all-centers users only. */
export default async function GovernorateFormationPage() {
  const user = await requirePermission("member.view");
  if (!seesAllCenters(user)) redirect("/forbidden");
  const formation = await withRecordAccess(getFormation(user, { kind: "governorate" }));
  return (
    <FormationView
      formation={formation}
      crumbs={[{ label: "المراكز", href: "/browse" }, { label: NO_CENTER_LABEL, href: "/browse/none/members" }, { label: "تشكيل الأمانة" }]}
      printHref="/browse/governorate/formation/print"
    />
  );
}
