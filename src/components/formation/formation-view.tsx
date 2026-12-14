import Link from "next/link";
import { AlertTriangle, Printer } from "lucide-react";
import { Breadcrumb } from "@/components/browse/breadcrumb";
import { NationalIdReveal } from "@/components/members/member-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FORMATION_DUPLICATE_TEXT, FORMATION_EMPTY_TEXT, formationSearchHref } from "@/lib/formation";
import { formatNumber } from "@/lib/format";
import type { Formation, FormationRow, FormationSlotRows } from "@/server/formation/queries";

/** The slot cell: its label, and the warning when a slot for one person has two or more. */
export function SlotLabel({ slot }: { slot: FormationSlotRows }) {
  return (
    <>
      {slot.label}
      {slot.duplicate && (
        <Badge variant="warning" className="mt-1 flex w-fit items-center gap-1" data-formation-duplicate>
          <AlertTriangle className="h-3 w-3" aria-hidden />
          {FORMATION_DUPLICATE_TEXT}
        </Badge>
      )}
    </>
  );
}

/**
 * The formation as the party's sheet (SPEC §7B): the leadership slots, one row per person, columns الموقع التنظيمي، الاسم،
 * الوظيفة، الرقم القومي، التلفون، العنوان. Each secretariat is a <tbody>; a slot's label is written once for its rows.
 */
export function FormationView({
  formation,
  crumbs,
  printHref,
}: {
  formation: Formation;
  crumbs: { label: string; href?: string }[];
  printHref: string;
}) {
  const col = formation.columns;
  const columnCount = 4 + Number(col.nationalId) + Number(col.phone);
  const head = formation.level.kind === "center" ? "أمين المركز" : "أمين المحافظة";

  const cells = (row: FormationRow) =>
    row.kind === "outOfScope" ? (
      <TableCell colSpan={columnCount - 1} className="text-muted-foreground">
        {row.text}
      </TableCell>
    ) : (
      <>
        <TableCell className="min-w-36">
          <Link href={`/members/${row.id}`} className="font-medium text-primary hover:underline">
            {row.fullName}
          </Link>
          {!row.active && (
            <Badge variant="neutral" className="ms-2 align-middle">
              غير نشط
            </Badge>
          )}
        </TableCell>
        <TableCell>{row.jobTitle ?? "—"}</TableCell>
        {col.nationalId && (
          <TableCell>
            <NationalIdReveal memberId={row.id} masked={row.nationalId ?? ""} canReveal={col.reveal} className="flex-wrap gap-x-1 gap-y-0" />
          </TableCell>
        )}
        {col.phone && (
          <TableCell className="whitespace-nowrap">
            <span dir="ltr">{row.phone}</span>
          </TableCell>
        )}
        <TableCell className="min-w-32">{row.address ?? "—"}</TableCell>
      </>
    );

  return (
    <div className="space-y-5">
      <Breadcrumb items={crumbs} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-primary">{formation.title}</h1>
          <p className="text-sm text-muted-foreground" data-formation-total={formation.total}>
            {formatNumber(formation.total)} شخص في {formatNumber(formation.filledSlots)} موقع من {formatNumber(formation.slotCount)}
            {formation.outOfScope > 0 && ` — منهم ${formatNumber(formation.outOfScope)} من خارج نطاق صلاحيتك`}
          </p>
          {formation.duplicateSlots > 0 && (
            <p className="flex items-center gap-1 text-sm text-brand-gold-text" data-formation-duplicates={formation.duplicateSlots}>
              <AlertTriangle className="h-4 w-4" aria-hidden />
              {formatNumber(formation.duplicateSlots)} موقع لفرد واحد يشغله أكثر من شخص
            </p>
          )}
        </div>
        <Button asChild variant="outline" size="sm" className="print:hidden">
          <Link href={printHref} prefetch={false}>
            <Printer className="h-4 w-4" aria-hidden />
            طباعة التشكيل
          </Link>
        </Button>
      </div>

      <p className="text-sm text-muted-foreground">
        يعرض التشكيل القيادات فقط: {head} ومساعديه وأعضاء هيئة المكتب، وأمين كل أمانة. باقي أعضاء الأمانات في ملفاتهم، وتجدهم في{" "}
        <Link href={formationSearchHref(formation.level)} prefetch={false} className="text-primary hover:underline">
          البحث المتقدم بمستوى الأمانة
        </Link>
        .
      </p>

      {formation.missingNames.length > 0 && (
        <p className="rounded-lg border border-brand-gold bg-brand-gold-soft p-3 text-sm text-brand-gold-text" role="alert" data-formation-missing>
          لم يُعثر في القوائم على: {formation.missingNames.map((n) => `«${n}»`).join("، ")}. يعتمد التشكيل على هذه الأسماء؛ راجع
          الإعدادات (الأمانات النوعية / الأدوار في الأمانات).
        </p>
      )}

      <Card className="shadow-card">
        <CardContent className="p-0">
          {/* No fixed width: beside the tree panel the columns share the space; a phone scrolls inside the card. */}
          <Table className="min-w-[40rem]" data-formation>
            <TableHeader>
              <TableRow className="bg-muted/60 hover:bg-muted/60">
                <TableHead className="min-w-32">الموقع التنظيمي</TableHead>
                <TableHead>الاسم</TableHead>
                <TableHead>الوظيفة</TableHead>
                {col.nationalId && <TableHead>الرقم القومي</TableHead>}
                {col.phone && <TableHead>التلفون</TableHead>}
                <TableHead>العنوان</TableHead>
              </TableRow>
            </TableHeader>
            {formation.secretariats.map((s) => (
              <TableBody key={s.id} className="border-t-2 border-input" data-formation-secretariat={s.id}>
                {s.slots.flatMap((slot) =>
                  slot.rows.length === 0 ? (
                    <TableRow key={slot.key} data-formation-row="empty" data-slot={slot.key}>
                      <TableCell className="border-e font-medium">{slot.label}</TableCell>
                      <TableCell colSpan={columnCount - 1} className="text-muted-foreground">
                        {FORMATION_EMPTY_TEXT}
                      </TableCell>
                    </TableRow>
                  ) : (
                    slot.rows.map((row, i) => (
                      <TableRow
                        key={`${slot.key}-${i}`}
                        data-formation-row={row.kind}
                        data-slot={slot.key}
                        data-member-id={row.kind === "member" ? row.id : undefined}
                      >
                        {i === 0 && (
                          <TableCell rowSpan={slot.rows.length} className="border-e align-top font-medium">
                            <SlotLabel slot={slot} />
                          </TableCell>
                        )}
                        {cells(row)}
                      </TableRow>
                    ))
                  ),
                )}
              </TableBody>
            ))}
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
