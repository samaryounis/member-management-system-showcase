import type { Metadata } from "next";
import Link from "next/link";
import { Landmark, MapPin, Network, Users } from "lucide-react";
import { Breadcrumb } from "@/components/browse/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatNumber } from "@/lib/format";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import { requirePermission } from "@/server/auth";
import { browseTree } from "@/server/browse/queries";

export const metadata: Metadata = { title: "المراكز والقرى" };

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-bold tabular-nums">{formatNumber(value)}</dd>
    </div>
  );
}

/** Level 1 (SPEC §7A): one card per center in scope, plus «أمانة المحافظة» for users who see all centers. */
export default async function BrowsePage() {
  const user = await requirePermission("member.view");
  const tree = await browseTree(user);

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ label: "المراكز" }]} />
      <div>
        <h1 className="text-2xl font-bold text-primary">المراكز والقرى</h1>
        <p className="text-sm text-muted-foreground">اختر مركزًا لعرض أعضائه أو قراه / وحداته الحزبية.</p>
      </div>

      {tree.centers.length === 0 && !tree.noCenter && (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">لا توجد مراكز في نطاقك.</p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
        {tree.noCenter && (
          <Card className="border-primary/30 shadow-card" data-center-card="none">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Landmark className="h-5 w-5 text-primary" aria-hidden />
                {NO_CENTER_LABEL}
              </CardTitle>
              <p className="text-xs text-muted-foreground">أعضاء على مستوى المحافظة بدون مركز حزبي</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="grid grid-cols-3 gap-2">
                <Stat label="الأعضاء" value={tree.noCenter.total} />
                <Stat label="النشطون" value={tree.noCenter.active} />
              </dl>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link href="/browse/none/members">
                    <Users className="h-4 w-4" aria-hidden />
                    أعضاء الأمانة
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href="/browse/governorate/formation">
                    <Network className="h-4 w-4" aria-hidden />
                    تشكيل الأمانة
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
        {tree.centers.map((c) => (
          <Card key={c.id} className="shadow-card" data-center-card={c.id}>
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">{c.name}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="grid grid-cols-3 gap-2">
                <Stat label="الأعضاء" value={c.total} />
                <Stat label="النشطون" value={c.active} />
                <Stat label="القرى" value={c.villages.length} />
              </dl>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link href={`/browse/${c.id}/members`}>
                    <Users className="h-4 w-4" aria-hidden />
                    أعضاء المركز
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/browse/${c.id}`}>
                    <MapPin className="h-4 w-4" aria-hidden />
                    القرى
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/browse/${c.id}/formation`}>
                    <Network className="h-4 w-4" aria-hidden />
                    تشكيل الأمانة
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
