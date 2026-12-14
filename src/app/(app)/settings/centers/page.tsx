import type { Metadata } from "next";
import { SettingsHeader } from "@/components/settings/settings-page";
import { StructureManager } from "@/components/settings/structure-manager";
import { requirePermission } from "@/server/auth";
import { listStructure } from "@/server/structure/service";

export const metadata: Metadata = { title: "المراكز" };

export default async function Page() {
  await requirePermission("settings.manage");
  const items = await listStructure("center");
  return (
    <div className="space-y-6">
      <SettingsHeader kind="center" note="مراكز محافظة أسيوط. الترتيب هنا هو ترتيب ظهورها في كل القوائم." />
      <StructureManager kind="center" items={items} />
    </div>
  );
}
