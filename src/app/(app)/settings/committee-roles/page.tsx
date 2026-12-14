import type { Metadata } from "next";
import { SettingsHeader } from "@/components/settings/settings-page";
import { StructureManager } from "@/components/settings/structure-manager";
import { requirePermission } from "@/server/auth";
import { listStructure } from "@/server/structure/service";

export const metadata: Metadata = { title: "الأدوار في الأمانات" };

export default async function Page() {
  await requirePermission("settings.manage");
  const items = await listStructure("committeeRole");
  return (
    <div className="space-y-6">
      <SettingsHeader kind="committeeRole" note="دور العضو داخل الأمانة التي ينتمي إليها." />
      <StructureManager kind="committeeRole" items={items} />
    </div>
  );
}
