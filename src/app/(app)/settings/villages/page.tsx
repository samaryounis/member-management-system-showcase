import type { Metadata } from "next";
import Link from "next/link";
import { SettingsHeader } from "@/components/settings/settings-page";
import { StructureManager } from "@/components/settings/structure-manager";
import { VillagesCsvImport } from "@/components/settings/villages-csv-import";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { requirePermission } from "@/server/auth";
import { db } from "@/server/db";
import { listStructure } from "@/server/structure/service";

export const metadata: Metadata = { title: "القرى / الوحدات الحزبية" };

/**
 * Villages per party center = the party units (SPEC §5, §11): a member's «الوحدة الحزبية» is one of the villages of
 * their party center. ?center=<id> filters the list.
 */
export default async function VillagesPage({ searchParams }: { searchParams: Promise<{ center?: string }> }) {
  await requirePermission("settings.manage");
  const centers = await db.center.findMany({
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: { id: true, name: true, _count: { select: { villages: true } } },
  });
  const requested = Number((await searchParams).center);
  const selected = centers.find((c) => c.id === requested)?.id;
  const items = await listStructure("village", { parentId: selected });

  const chip = (href: string, label: string, active: boolean) => (
    <Link
      key={href}
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-full border px-3 py-1 text-sm transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="space-y-6">
      <SettingsHeader
        kind="village"
        note="القرى هي الوحدات الحزبية لكل مركز: «الوحدة الحزبية» للعضو تُختار من قرى مركزه الحزبي. نفس الاسم مسموح في مركزين مختلفين، وغير مسموح مرتين في نفس المركز."
      />
      <nav aria-label="تصفية حسب المركز" className="flex flex-wrap gap-2">
        {chip("/settings/villages", "كل المراكز", !selected)}
        {centers.map((c) =>
          chip(`/settings/villages?center=${c.id}`, `${c.name} (${formatNumber(c._count.villages)})`, selected === c.id),
        )}
      </nav>
      <StructureManager
        key={selected ?? "all"}
        kind="village"
        items={items}
        parents={centers.map(({ id, name }) => ({ id, name }))}
        defaultParentId={selected}
      />
      <VillagesCsvImport />
    </div>
  );
}
