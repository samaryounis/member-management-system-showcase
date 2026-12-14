import type { Metadata } from "next";
import { SettingsHeader } from "@/components/settings/settings-page";
import { StructureManager } from "@/components/settings/structure-manager";
import { requirePermission } from "@/server/auth";
import { listStructure } from "@/server/structure/service";

export const metadata: Metadata = { title: "الأمانات النوعية" };

export default async function Page() {
  await requirePermission("settings.manage");
  const items = await listStructure("committee");
  return (
    <div className="space-y-6">
      <SettingsHeader
        kind="committee"
        note="كل أمانة موجودة على مستوى المحافظة وفي كل مركز. مستوى العضو في الأمانة ودوره يُختاران في استمارة العضو."
      />
      <StructureManager kind="committee" items={items} />
    </div>
  );
}
