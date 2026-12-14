import type { Metadata } from "next";
import Link from "next/link";
import { SettingsHeader } from "@/components/settings/settings-page";
import { StructureManager } from "@/components/settings/structure-manager";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { requirePermission } from "@/server/auth";
import { db } from "@/server/db";
import { listStructure } from "@/server/structure/service";

export const metadata: Metadata = { title: "محافظات ومراكز الإقامة" };

/**
 * Personal-origin lists (SPEC §5, §11): Egypt's governorates and their مركز / قسم / مدينة units, used for the member's
 * محل الإقامة (not the party structure). Loaded by the origin_places migration (docs/EGYPT_DISTRICTS.md); Super Admin
 * edits them here. ?gov=<id> shows one governorate's units (default: the first governorate).
 */
export default async function OriginsPage({ searchParams }: { searchParams: Promise<{ gov?: string }> }) {
  await requirePermission("settings.manage");
  const govs = await db.originGovernorate.findMany({
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: { id: true, name: true, _count: { select: { districts: true } } },
  });
  const requested = Number((await searchParams).gov);
  const selected = govs.find((g) => g.id === requested)?.id ?? govs[0]?.id;
  const [governorates, districts] = await Promise.all([
    listStructure("originGov"),
    selected ? listStructure("originDistrict", { parentId: selected }) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <SettingsHeader
        kind="originGov"
        note="محل إقامة العضو: كل محافظات مصر ومراكزها وأقسامها (المصدر: الجهاز المركزي للتعبئة العامة والإحصاء عبر OCHA، ٢٠٢٥). منفصلة عن الهيكل الحزبي. يختار العضو «أخرى» إذا لم يجد المركز أو القسم."
      />
      <StructureManager kind="originGov" items={governorates} />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">مراكز وأقسام ومدن المحافظة</h2>
        <nav aria-label="اختيار المحافظة" className="flex flex-wrap gap-2">
          {govs.map((g) => (
            <Link
              key={g.id}
              href={`/settings/origins?gov=${g.id}`}
              aria-current={selected === g.id ? "page" : undefined}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition-colors",
                selected === g.id ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
              )}
            >
              {g.name} ({formatNumber(g._count.districts)})
            </Link>
          ))}
        </nav>
        <StructureManager
          key={selected ?? "none"}
          kind="originDistrict"
          items={districts}
          parents={govs.map(({ id, name }) => ({ id, name }))}
          defaultParentId={selected}
        />
      </section>
    </div>
  );
}
