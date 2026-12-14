import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MapPin, Users } from "lucide-react";
import { Breadcrumb } from "@/components/browse/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatNumber } from "@/lib/format";
import { requirePermission } from "@/server/auth";
import { loadBrowseGroup } from "@/server/browse/page-access";
import { browseTree } from "@/server/browse/queries";

export const metadata: Metadata = { title: "قرى المركز" };

/** Level 2b (SPEC §7A): the villages (party units) of one center, plus "بدون قرية محددة". */
export default async function CenterVillagesPage({ params }: { params: Promise<{ centerId: string }> }) {
  const user = await requirePermission("member.view");
  const { centerId } = await params;
  const group = await loadBrowseGroup(user, centerId);
  if (group.centerId === "none") redirect("/browse/none/members"); // أمانة المحافظة has no villages

  const center = (await browseTree(user)).centers.find((c) => c.id === group.centerId)!;
  const cards = [
    ...center.villages.map((v) => ({ key: String(v.id), name: v.name, total: v.total, muted: false })),
    { key: "none", name: "بدون قرية محددة", total: center.noVillage, muted: true },
  ];

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ label: "المراكز", href: "/browse" }, { label: center.name }]} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary">قرى مركز {center.name}</h1>
          <p className="text-sm text-muted-foreground">
            {formatNumber(center.villages.length)} قرية / وحدة حزبية — {formatNumber(center.total)} عضو في المركز
          </p>
        </div>
        <Button asChild size="sm">
          <Link href={`/browse/${center.id}/members`}>
            <Users className="h-4 w-4" aria-hidden />
            كل أعضاء المركز
          </Link>
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {cards.map((v) => (
          <Link key={v.key} href={`/browse/${center.id}/${v.key}`} className="group" data-village-card={v.key}>
            <Card className="h-full shadow-card transition-colors group-hover:border-primary/40">
              <CardContent className="flex items-center gap-3 p-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                  <MapPin className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate font-medium ${v.muted ? "text-muted-foreground" : ""}`}>{v.name}</span>
                  <span className="text-sm text-muted-foreground">{formatNumber(v.total)} عضو</span>
                </span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
      {center.villages.length === 0 && (
        <p className="text-sm text-muted-foreground">لم تُسجل قرى لهذا المركز بعد (تضاف من الإعدادات ← القرى / الوحدات الحزبية).</p>
      )}
    </div>
  );
}
