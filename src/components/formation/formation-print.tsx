import Link from "next/link";
import { BrandLogo } from "@/components/common/brand-logo";
import { PrintButton } from "@/components/common/print-button";
import { Button } from "@/components/ui/button";
import { GOVERNORATE_NAME, PARTY_NAME } from "@/lib/constants";
import { FORMATION_DUPLICATE_TEXT, FORMATION_EMPTY_TEXT, type FormationColumns } from "@/lib/formation";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { SessionUser } from "@/lib/permissions";
import type { Formation, FormationRow, FormationSecretariat, FormationSlotRows } from "@/server/formation/queries";

/** This page only: A4 landscape (globals.css sets A4 portrait for the other prints). */
const LANDSCAPE = "@media print { @page { size: A4 landscape; margin: 10mm; } }";

const CELL = "border border-neutral-400 p-1 align-top";
const TABLE = "w-full table-fixed border-collapse text-[10.5px] leading-snug";

/** Column widths in %, from fixed weights, so every table of the sheet lines up. */
function columnWidths(col: FormationColumns): number[] {
  const weights = [16, 19, 13, ...(col.nationalId ? [13] : []), ...(col.phone ? [10] : []), 29];
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => (w / sum) * 100);
}

function Cols({ widths }: { widths: number[] }) {
  return (
    <colgroup>
      {widths.map((w, i) => (
        <col key={i} style={{ width: `${w}%` }} />
      ))}
    </colgroup>
  );
}

/**
 * Print view of the formation (SPEC §7B): A4 landscape, logo, title and date. A secretariat with several slots (أمانة
 * المركز / المحافظة) is a block the browser keeps on one page when it fits, each slot a <tbody> that is never split. The
 * other secretariats (one slot each) share one table whose header row repeats on every page; each is a <tbody> never split.
 * Options (GET): «إخفاء الأمانات الفارغة» (?hideEmpty=1: secretariats with nobody in their slots), «طباعة الرقم القومي
 * كاملاً» (?fullId=1, users with nationalId.reveal only; one audit row, written by getFormation).
 */
export function FormationPrint({
  user,
  formation,
  backHref,
  hideEmpty,
}: {
  user: SessionUser;
  formation: Formation;
  backHref: string;
  hideEmpty: boolean;
}) {
  const col = formation.columns;
  const widths = columnWidths(col);
  const span = widths.length - 1;
  const shown = hideEmpty ? formation.secretariats.filter((s) => s.count > 0) : formation.secretariats;

  // A secretariat with several slots is its own block; runs of one-slot secretariats share a table.
  const blocks: ({ kind: "own"; s: FormationSecretariat } | { kind: "shared"; list: FormationSecretariat[] })[] = [];
  for (const s of shown) {
    const last = blocks[blocks.length - 1];
    if (s.slots.length > 1) blocks.push({ kind: "own", s });
    else if (last?.kind === "shared") last.list.push(s);
    else blocks.push({ kind: "shared", list: [s] });
  }

  const notice = `مستند داخلي سري — ${
    !col.nationalId
      ? `لا يحتوي على أرقام قومية${col.phone ? "" : " أو أرقام هواتف"}`
      : formation.fullNationalIds
        ? "يحتوي على أرقام قومية كاملة"
        : "الأرقام القومية مخفية جزئيًا"
  }`;
  /**
   * The notice is the last row of the last <tbody>, without borders: that group is never split, so the notice always prints
   * with the last rows (a paragraph after the table could land alone on an extra page).
   */
  const footer = (
    <tr data-print-footer>
      <td colSpan={widths.length} className="pt-3 text-center text-[10px] text-neutral-500">
        {notice}
      </td>
    </tr>
  );

  const header = (first: string) => (
    <thead>
      <tr className="bg-neutral-100">
        <th className={`${CELL} text-start text-[11.5px] font-bold`}>{first}</th>
        <th className={`${CELL} text-start`}>الاسم</th>
        <th className={`${CELL} text-start`}>الوظيفة</th>
        {col.nationalId && <th className={CELL}>الرقم القومي</th>}
        {col.phone && <th className={CELL}>التلفون</th>}
        <th className={`${CELL} text-start`}>العنوان</th>
      </tr>
    </thead>
  );

  const cells = (row: FormationRow) =>
    row.kind === "outOfScope" ? (
      <td colSpan={span} className={`${CELL} text-neutral-600`}>
        {row.text}
      </td>
    ) : (
      <>
        <td className={CELL}>
          {row.fullName}
          {!row.active && <span className="ms-1 whitespace-nowrap text-[9px] text-neutral-600">(غير نشط)</span>}
        </td>
        <td className={CELL}>{row.jobTitle ?? ""}</td>
        {col.nationalId && (
          <td className={`${CELL} text-center font-mono`} dir="ltr" data-print-national-id>
            {row.nationalId}
          </td>
        )}
        {col.phone && (
          <td className={`${CELL} text-center`} dir="ltr">
            {row.phone}
          </td>
        )}
        <td className={CELL}>{row.address ?? ""}</td>
      </>
    );

  /** One slot's rows: the label once (with the warning), or «لم يُحدد». */
  const slotRows = (slot: FormationSlotRows) =>
    slot.rows.length === 0 ? (
      <tr key={slot.key} data-print-row="empty">
        <td className={`${CELL} font-medium`}>{slot.label}</td>
        <td colSpan={span} className={`${CELL} text-neutral-600`}>
          {FORMATION_EMPTY_TEXT}
        </td>
      </tr>
    ) : (
      slot.rows.map((row, i) => (
        <tr key={`${slot.key}-${i}`} data-print-row={row.kind}>
          {i === 0 && (
            <td rowSpan={slot.rows.length} className={`${CELL} font-medium`}>
              {slot.label}
              {slot.duplicate && (
                <span className="mt-0.5 block w-fit rounded border border-neutral-500 px-1 text-[9px] font-bold" data-print-duplicate>
                  ⚠ {FORMATION_DUPLICATE_TEXT}
                </span>
              )}
            </td>
          )}
          {cells(row)}
        </tr>
      ))
    );

  return (
    <div className="space-y-4 print:space-y-0">
      <style>{LANDSCAPE}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 shadow-card print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <PrintButton />
          <Button asChild variant="outline">
            <Link href={backHref}>العودة للتشكيل</Link>
          </Button>
        </div>
        <form method="get" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {col.reveal && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="fullId"
                value="1"
                defaultChecked={formation.fullNationalIds}
                className="h-4 w-4 accent-[hsl(var(--primary))]"
              />
              طباعة الرقم القومي كاملاً
              <span className="text-xs text-muted-foreground">(تُسجل في سجل العمليات)</span>
            </label>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" name="hideEmpty" value="1" defaultChecked={hideEmpty} className="h-4 w-4 accent-[hsl(var(--primary))]" />
            إخفاء الأمانات الفارغة
          </label>
          <Button type="submit" variant="outline" size="sm">
            تطبيق
          </Button>
        </form>
      </div>

      {/* On screen the sheet follows the width it gets (a phone scrolls inside this box); on paper it is the page. */}
      <div className="overflow-x-auto print:overflow-visible">
        <article
          className="theme-light mx-auto min-w-[190mm] max-w-[297mm] bg-white p-6 text-black shadow-card print:min-w-0 print:max-w-none print:p-0 print:shadow-none"
          data-formation-print
          data-full-id={formation.fullNationalIds}
        >
          <header className="mb-3 flex items-center gap-4 border-b-2 border-primary pb-3">
            <BrandLogo height={56} />
            <div className="flex-1">
              <p className="text-base font-bold">{PARTY_NAME}</p>
              <p className="text-xs">أمانة محافظة {GOVERNORATE_NAME}</p>
            </div>
            <div className="text-left text-xs">
              <p>{formatDateTime(new Date())}</p>
              <p>طبع بواسطة: {user.fullName}</p>
            </div>
          </header>
          <h1 className="text-center text-lg font-bold">{formation.title}</h1>
          <p className="mb-2 text-center text-xs">
            {formatNumber(formation.total)} شخص في {formatNumber(formation.filledSlots)} موقع من {formatNumber(formation.slotCount)}
            {formation.outOfScope > 0 && ` — منهم ${formatNumber(formation.outOfScope)} من خارج نطاق صلاحيتك`}
            {formation.duplicateSlots > 0 && ` — ${formatNumber(formation.duplicateSlots)} موقع لفرد واحد يشغله أكثر من شخص`}
            {hideEmpty && " — الأمانات الفارغة غير مطبوعة"}
          </p>

          {blocks.map((b, bi) =>
            b.kind === "own" ? (
              <section key={b.s.id} className="mt-2 break-inside-avoid" data-print-block={b.s.id}>
                <table className={TABLE}>
                  <Cols widths={widths} />
                  {header(b.s.name)}
                  {b.s.slots.map((slot, i) => (
                    <tbody key={slot.key} className="break-inside-avoid" data-print-group={slot.key}>
                      {slotRows(slot)}
                      {bi === blocks.length - 1 && i === b.s.slots.length - 1 && footer}
                    </tbody>
                  ))}
                </table>
              </section>
            ) : (
              <section key={`shared-${b.list[0]!.id}`} className="mt-2">
                <table className={TABLE}>
                  <Cols widths={widths} />
                  {header("الموقع التنظيمي")}
                  {b.list.map((s, i) => (
                    <tbody key={s.id} className="break-inside-avoid" data-print-group={s.id}>
                      {s.slots.flatMap(slotRows)}
                      {bi === blocks.length - 1 && i === b.list.length - 1 && footer}
                    </tbody>
                  ))}
                </table>
              </section>
            ),
          )}
          {blocks.length === 0 && (
            <>
              <p className="mt-4 text-center text-sm">لا يوجد أحد في التشكيل على هذا المستوى.</p>
              <p className="mt-3 text-center text-[10px] text-neutral-500" data-print-footer>
                {notice}
              </p>
            </>
          )}
        </article>
      </div>
    </div>
  );
}
