import type { Metadata } from "next";
import { SettingsHeader } from "@/components/settings/settings-page";
import { StructureManager } from "@/components/settings/structure-manager";
import { requirePermission } from "@/server/auth";
import { listStructure } from "@/server/structure/service";

export const metadata: Metadata = { title: "المناصب الحزبية" };

export default async function Page() {
  await requirePermission("settings.manage");
  const items = await listStructure("position");
  return (
    <div className="space-y-6">
      <SettingsHeader kind="position" note="المناصب الحزبية بالترتيب الذي تظهر به في القوائم والتقارير." />
      <StructureManager kind="position" items={items} />
    </div>
  );
}
