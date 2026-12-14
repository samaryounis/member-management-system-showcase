import { Fragment } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { PrintButton } from "@/components/common/print-button";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Button } from "@/components/ui/button";
import { BRAND, DECLARATION_TEXT, GOVERNORATE_NAME, PARTY_NAME } from "@/lib/constants";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import {
  ACTIVITY_TYPE_LABELS,
  ATTACHMENT_FIELDS,
  ATTACHMENT_LABELS,
  CONSENT_METHOD_LABELS,
  EDUCATION_LABELS,
  FORM_TYPE_LABELS,
  FORM_TYPES,
  GENDER_LABELS,
  MARITAL_LABELS,
  MARITAL_STATUSES,
  MILITARY_LABELS,
  MILITARY_STATUSES,
  NO_CENTER_LABEL,
  OCCUPATION_FIELDS,
  OCCUPATION_LABELS,
  PARTICIPATION_LABELS,
} from "@/lib/member-labels";
import { hasPermission } from "@/lib/permissions";
import { requirePermission } from "@/server/auth";
import { withRecordAccess } from "@/server/page-access";
import { getMemberFile } from "@/server/members/queries";
import { SECRETARIAT_LABEL } from "@/lib/secretariat";
import { revealNationalId } from "@/server/members/service";

export const metadata: Metadata = { title: "طباعة استمارة العضوية" };

type Value = React.ReactNode;
/** A label/value pair; `wide` takes the whole row. */
type Pair = { label: string; value: Value; wide?: boolean };

/** Empty value = a dotted line to fill in by hand, like the paper form. */
function V({ value }: { value: Value }) {
  return value === null || value === undefined || value === "" ? (
    <span className="inline-block min-w-24 border-b border-dotted border-neutral-400">&nbsp;</span>
  ) : (
    <>{value}</>
  );
}

/** A small printed box: ☒ when checked. */
function Box({ checked, label }: { checked: boolean; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span className="inline-flex h-3.5 w-3.5 items-center justify-center border border-neutral-800 text-[10px] font-bold leading-none">
        {checked ? "✓" : ""}
      </span>
      {label}
    </span>
  );
}

function Choices<T extends string>({ options, labels, value }: { options: readonly T[]; labels: Readonly<Record<T, string>>; value: T | null }) {
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1">
      {options.map((o) => (
        <Box key={o} checked={value === o} label={labels[o]} />
      ))}
    </span>
  );
}

/** Long text gets a whole row instead of wrapping inside a half-width cell (keeps the form within 2 pages). */
const LONG_VALUE = 34;
/** Characters of free text (incl. syndicates) above which the dense layout is used. */
const DENSE_FROM = 900;
const isWide = (p: Pair) => p.wide || (typeof p.value === "string" && p.value.length > LONG_VALUE);

/**
 * One section of the form: title bar + label/value pairs, two pairs per row.
 * Sections may continue on the next page (rows never split, the title stays with its first row), so no space is
 * wasted at the bottom of page 1.
 */
function Block({ n, title, pairs, children }: { n: number; title: string; pairs?: Pair[]; children?: React.ReactNode }) {
  const rows: Pair[][] = [];
  for (const p of pairs ?? []) {
    const last = rows[rows.length - 1];
    if (!isWide(p) && last && last.length === 1 && !isWide(last[0]!)) last.push(p);
    else rows.push([p]);
  }
  return (
    <section>
      <h2 className="flex break-after-avoid items-center gap-2 bg-primary px-2 py-0.5 text-[12px] font-bold text-white print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]">
        <span>{formatNumber(n)}.</span>
        {title}
      </h2>
      {rows.length > 0 && (
        <table className="w-full table-fixed border-collapse border border-neutral-400 text-[11px] group-data-[dense=true]:text-[9.5px]">
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className="break-inside-avoid border-b border-neutral-300">
                {row.map((p) => (
                  <Cell key={p.label} pair={p} span={row.length === 1 ? 3 : 1} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {children}
    </section>
  );
}

function Cell({ pair, span }: { pair: Pair; span: number }) {
  return (
    <>
      <th className="w-[19%] bg-neutral-100 px-1.5 py-[3px] text-start align-top font-semibold group-data-[dense=true]:py-px print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]">
        {pair.label}
      </th>
      <td colSpan={span} className="px-1.5 py-[3px] align-top group-data-[dense=true]:py-px">
        <V value={pair.value} />
      </td>
    </>
  );
}

/** A label with a line to write on (pre-filled when the system knows the value). */
function SignLine({ label, value }: { label: string; value?: string | null }) {
  return (
    <p className="flex items-end gap-1.5">
      <span className="shrink-0">{label}:</span>
      <span className="min-h-5 flex-1 border-b border-dotted border-neutral-500 pb-0.5">{value ?? " "}</span>
    </p>
  );
}

const d = (x: Date | null | undefined) => (x ? formatDate(x) : null);
const year = (n: number | null) => (n ? n.toLocaleString("ar-EG", { useGrouping: false }) : null);
const yesNo = (v: boolean) => (
  <span className="flex gap-4">
    <Box checked={v} label="نعم" />
    <Box checked={!v} label="لا" />
  </span>
);

/**
 * A4 membership form in the layout of the party's official paper form (استمارة عضوية, SPEC §6 print view):
 * same sections and order, أول مرة / تجديد boxes, a 4×6 photo box, the official declaration with name / signature /
 * date lines, and the "قرار أمانة العضوية" box (fee paid, payment date, collector's signature, attachments list).
 * Two pages at most. The national ID is masked unless the user may reveal it AND ticks "طباعة الرقم القومي كاملاً"
 * (?fullId=1) — that request is audited as member.printFullId. "طباعة سجل الفعاليات" (?activities=1) adds the
 * member's activities on a separate extra page (off by default).
 * Fields this user may not see (phones, email, ID card dates, fee) print as blank lines.
 */
export default async function PrintMemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fullId?: string; activities?: string }> }) {
  const user = await requirePermission("member.view");
  const { id } = await params;
  const m = await withRecordAccess(getMemberFile(user, id));
  const canReveal = hasPermission(user, "nationalId.reveal");
  const sp = await searchParams;
  const wantsFull = sp.fullId === "1" && canReveal;
  const withActivities = sp.activities === "1";
  const nationalId = wantsFull ? await revealNationalId(user, id, "print") : m.maskedNationalId;
  const occ = OCCUPATION_FIELDS[m.occupationStatus];
  const working = occ.includes("jobTitle");
  const logoHeight = 64;
  const logoWidth = Math.round((BRAND.logo.width / BRAND.logo.height) * logoHeight);
  const declaration = DECLARATION_TEXT.replace("{name}", m.fullName);
  // Very full forms (long texts, many syndicates) print denser so they still fit on 2 A4 pages.
  const textLength = [
    m.address, m.higherDegrees, m.jobTitle, m.employer, m.employerAddress, m.qualification, m.university, m.faculty,
    m.previousParty?.name, m.previousParty?.position, m.parliament?.district, m.parliament?.term, m.award?.body,
  ].reduce((n, v) => n + (v?.length ?? 0), 0);
  const dense = textLength + m.syndicates.reduce((n, x) => n + 40 + x.institutionName.length, 0) > DENSE_FROM;
  const syndicateRows: ((typeof m.syndicates)[number] | null)[][] = [];
  for (let i = 0; i < Math.max(1, m.syndicates.length); i += 2) syndicateRows.push([m.syndicates[i] ?? null, m.syndicates[i + 1] ?? null]);

  return (
    <div className="mx-auto max-w-[210mm] space-y-4">
      {/* Screen-only toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 shadow-card print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <PrintButton />
          <Button asChild variant="outline">
            <Link href={`/members/${id}`}>العودة لملف العضو</Link>
          </Button>
        </div>
        <form method="get" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {canReveal && (
            <label className="flex items-center gap-2">
              <input type="checkbox" name="fullId" value="1" defaultChecked={wantsFull} className="h-4 w-4 accent-[hsl(var(--primary))]" />
              طباعة الرقم القومي كاملاً
              <span className="text-xs text-muted-foreground">(تُسجل في سجل العمليات)</span>
            </label>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" name="activities" value="1" defaultChecked={withActivities} className="h-4 w-4 accent-[hsl(var(--primary))]" />
            طباعة سجل الفعاليات (صفحة إضافية)
          </label>
          <Button type="submit" variant="outline" size="sm">
            تطبيق
          </Button>
        </form>
      </div>

      {/* The A4 sheet; on a phone it keeps its paper width and scrolls inside this box (globals.css) */}
      <div data-sheet-scroll>
      <article className="theme-light group space-y-2.5 bg-white p-8 text-neutral-900 shadow-card data-[dense=true]:space-y-1.5 print:p-0 print:shadow-none" data-print-form data-dense={dense}>
        <header className="flex items-start gap-4 border-b-2 border-primary pb-2">
          <div className="flex flex-1 items-center gap-3">
            <Image src={BRAND.logo.src} alt={BRAND.alt} width={logoWidth} height={logoHeight} priority />
            <div className="space-y-1">
              <p className="text-base font-bold">{PARTY_NAME}</p>
              <p className="text-xs">أمانة محافظة {GOVERNORATE_NAME} — أمانة العضوية</p>
              <p className="text-2xl font-extrabold text-primary">إستمارة عضوية</p>
              <div className="flex gap-6 text-sm">
                {FORM_TYPES.map((t) => (
                  <Box key={t} checked={m.formType === t} label={FORM_TYPE_LABELS[t]} />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-1 pt-2 text-[12px]">
                <p>
                  كود الحزب: {m.partyCode ? <span dir="ltr" className="font-mono font-bold">{m.partyCode}</span> : <V value={null} />}
                </p>
                <p>
                  حالة العضوية: <span className="font-bold">{m.status === "ACTIVE" ? "نشط" : "غير نشط"}</span>
                </p>
              </div>
            </div>
          </div>
          {/* 4×6 cm photo box */}
          <div className="flex h-[60mm] w-[40mm] shrink-0 items-center justify-center overflow-hidden border border-neutral-500 text-center text-xs text-neutral-500">
            {m.hasPhoto ? (
              <MemberAvatar memberId={m.id} name={m.fullName} hasPhoto className="h-full w-full rounded-none border-0" />
            ) : (
              <span>
                صورة شخصية
                <br />٤ × ٦
              </span>
            )}
          </div>
        </header>

        <Block
          n={1}
          title="البيانات الشخصية"
          pairs={[
            { label: "الاسم رباعي", value: <span className="font-bold">{m.fullName}</span>, wide: true },
            { label: "تاريخ الميلاد", value: d(m.birthDate) },
            { label: "النوع", value: GENDER_LABELS[m.gender] },
            { label: "رقم الموبايل", value: m.phone && <span dir="ltr">{m.phone}</span> },
            { label: "رقم آخر / واتساب", value: m.phone2 && <span dir="ltr">{m.phone2}</span> },
            { label: "البريد الإلكتروني", value: m.email && <span dir="ltr">{m.email}</span>, wide: true },
            { label: "المحافظة", value: m.origin.governorate },
            { label: "المركز / القسم", value: m.origin.district },
            { label: "القرية", value: m.origin.village },
            { label: "العنوان", value: m.address },
          ]}
        />

        <Block
          n={2}
          title="البطاقة"
          pairs={[
            { label: "الرقم القومي", value: <span dir="ltr" className="font-mono">{nationalId}</span>, wide: true },
            { label: "تاريخ الصدور", value: m.idCard ? d(m.idCard.issueDate) : null },
            { label: "تاريخ الانتهاء", value: m.idCard ? d(m.idCard.expiryDate) : null },
          ]}
        />

        <Block
          n={3}
          title="البيانات الحزبية"
          pairs={[
            { label: "المحافظة", value: GOVERNORATE_NAME },
            { label: "المركز", value: m.center ?? NO_CENTER_LABEL },
            { label: "الوحدة الحزبية", value: m.partyUnit },
            { label: "كود الحزب", value: m.partyCode ? <span dir="ltr" className="font-mono">{m.partyCode}</span> : null },
            { label: "المنصب الحزبي", value: m.position },
            { label: SECRETARIAT_LABEL, value: m.committee && (m.committeeRole ? `${m.committee} (${m.committeeRole})` : m.committee) },
            { label: "تاريخ الانضمام", value: d(m.joinDate), wide: true },
          ]}
        />

        <Block
          n={4}
          title="التعليم"
          pairs={[
            { label: "الحالة المهنية", value: OCCUPATION_LABELS[m.occupationStatus] },
            { label: "المؤهل الدراسي", value: m.educationLevel ? EDUCATION_LABELS[m.educationLevel] : null },
            ...(occ.includes("university") ? [{ label: "الجامعة / الكلية", value: [m.university, m.faculty].filter(Boolean).join(" — ") || null }] : []),
            ...(occ.includes("academicYear") ? [{ label: "الفرقة الدراسية", value: m.academicYear ? formatNumber(m.academicYear) : null }] : []),
            ...(occ.includes("graduationYear") ? [{ label: "سنة التخرج", value: year(m.graduationYear) }] : []),
            ...(occ.includes("qualification") ? [{ label: "المؤهل", value: m.qualification }] : []),
            { label: "الدرجات العلمية الأعلى", value: m.higherDegrees, wide: true },
          ]}
        />

        <Block
          n={5}
          title="الحالة الاجتماعية والخدمة العسكرية"
          pairs={[
            { label: "الحالة الاجتماعية", value: <Choices options={MARITAL_STATUSES} labels={MARITAL_LABELS} value={m.maritalStatus} />, wide: true },
            {
              label: "الخدمة العسكرية",
              value: m.gender === "FEMALE" ? "لا تنطبق" : <Choices options={MILITARY_STATUSES} labels={MILITARY_LABELS} value={m.militaryStatus} />,
              wide: true,
            },
          ]}
        />

        <Block
          n={6}
          title="بيانات العمل"
          pairs={[
            { label: "الوظيفة", value: working ? m.jobTitle : "لا ينطبق" },
            { label: "جهة العمل", value: working ? m.employer : null },
            { label: "عنوان جهة العمل", value: working ? m.employerAddress : null, wide: true },
          ]}
        />

        <Block
          n={7}
          title="الخبرات السياسية"
          pairs={[
            { label: "عضوية حزب سابق", value: yesNo(!!m.previousParty), wide: true },
            ...(m.previousParty
              ? [
                  { label: "اسم الحزب", value: m.previousParty.name },
                  { label: "الموقع التنظيمي", value: m.previousParty.position },
                  { label: "تاريخ الانضمام", value: d(m.previousParty.joinDate) },
                  { label: "تاريخ انتهاء العضوية", value: d(m.previousParty.endDate) },
                ]
              : []),
            { label: "عضوية البرلمان", value: yesNo(!!m.parliament), wide: true },
            ...(m.parliament
              ? [
                  { label: "الدائرة الانتخابية", value: m.parliament.district },
                  { label: "الفصل التشريعي", value: m.parliament.term },
                ]
              : []),
          ]}
        />

        {/* Two syndicates per row (up to 10 per member) */}
        <Block n={8} title="عضوية النقابات">
          <table className="w-full table-fixed border-collapse border border-neutral-400 text-[10.5px] group-data-[dense=true]:text-[9px]">
            <thead className="bg-neutral-100 print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]">
              <tr>
                {[0, 1].map((k) => (
                  <Fragment key={k}>
                    <th className="w-6 px-1 py-[3px] text-start">م</th>
                    <th className="px-1.5 py-[3px] text-start">اسم الجهة / النقابة</th>
                    <th className="w-[19%] px-1.5 py-[3px] text-start">رقم العضوية</th>
                  </Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {syndicateRows.map((pair, r) => (
                <tr key={r} className="break-inside-avoid border-t border-neutral-300">
                  {pair.map((s, k) => {
                    const i = r * 2 + k;
                    return (
                      <Fragment key={k}>
                        <td className="px-1 py-[3px] group-data-[dense=true]:py-px">{s || i === 0 ? formatNumber(i + 1) : null}</td>
                        <td className="break-words px-1.5 py-[3px] group-data-[dense=true]:py-px">{s ? s.institutionName : i === 0 ? "لا يوجد" : null}</td>
                        <td className="break-all px-1.5 py-[3px] font-mono text-[9.5px] group-data-[dense=true]:py-px group-data-[dense=true]:text-[8.5px]">{s?.membershipNumber ? <span dir="ltr">{s.membershipNumber}</span> : null}</td>
                      </Fragment>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Block>

        <Block
          n={9}
          title="الأوسمة والجوائز"
          pairs={[
            { label: "أوسمة أو جوائز", value: yesNo(!!m.award), wide: true },
            ...(m.award
              ? [
                  { label: "جهة المنح", value: m.award.body },
                  { label: "التاريخ", value: d(m.award.date) },
                ]
              : []),
          ]}
        />

        {/* Declaration (الإقرار) — the party's official wording, with name / signature / date lines like the paper form */}
        <section className="break-inside-avoid border border-neutral-500 p-3">
          <h2 className="mb-1.5 text-center text-sm font-bold">إقرار</h2>
          <p className="text-justify text-[12px] leading-6 group-data-[dense=true]:text-[11px] group-data-[dense=true]:leading-5">{declaration}</p>
          <div className="mt-3 grid grid-cols-[1.7fr_1fr_1fr] gap-6 text-[12px]">
            <SignLine label="الاسم" value={m.fullName} />
            <SignLine label="التوقيع" />
            <SignLine label="التاريخ" value={m.consentDate ? formatDate(m.consentDate) : null} />
          </div>
          {m.consentDate && (
            <p className="mt-2 text-[10px] text-neutral-600">مسجل في النظام: {CONSENT_METHOD_LABELS[m.consentMethod!]} بتاريخ {formatDate(m.consentDate)}.</p>
          )}
        </section>

        {/* "قرار أمانة العضوية" box, as on the paper form: fee paid, payment date, collector's signature; attachments.
            Fee values print only for users who may see the fee (m.fee is null otherwise). */}
        <section className="break-inside-avoid border-2 border-neutral-800" data-decision-box>
          <h2 className="border-b border-neutral-800 py-1 text-center text-sm font-bold">قرار أمانة العضوية</h2>
          <table className="w-full table-fixed border-collapse text-center text-[12px]">
            <thead className="bg-neutral-100 print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]">
              <tr className="border-b border-neutral-500">
                <th className="border-e border-neutral-500 px-2 py-1 font-semibold">قيمة سداد رسوم العضوية</th>
                <th className="border-e border-neutral-500 px-2 py-1 font-semibold">تاريخ السداد</th>
                <th className="px-2 py-1 font-semibold">توقيع محصل الاشتراك أو إرفاق إيصال السداد</th>
              </tr>
            </thead>
            <tbody>
              <tr className="h-12 border-b border-neutral-500 group-data-[dense=true]:h-10">
                <td className="border-e border-neutral-500 px-2 align-middle">{m.fee?.amount != null ? `${formatNumber(m.fee.amount)} جنيه` : null}</td>
                <td className="border-e border-neutral-500 px-2 align-middle">{m.fee?.paidDate ? formatDate(m.fee.paidDate) : null}</td>
                <td className="px-2 align-middle" />
              </tr>
            </tbody>
          </table>
          <div className="space-y-1 px-3 py-2 text-[12px]">
            <p className="font-semibold">المرفقات:</p>
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              {ATTACHMENT_FIELDS.map((f) => (
                <Box key={f} checked={m.attachments[f]} label={ATTACHMENT_LABELS[f]} />
              ))}
            </div>
            {m.fee?.receiptNumber && (
              <p className="pt-1 text-[10px] text-neutral-600">
                رقم الإيصال المسجل في النظام: <span dir="ltr">{m.fee.receiptNumber}</span>
              </p>
            )}
          </div>
        </section>

        <p className="text-center text-[9px] text-neutral-500">
          طُبعت في {formatDateTime(new Date())} بواسطة {user.fullName} — مستند داخلي سري
        </p>

        {withActivities && (
          <section className="break-before-page space-y-2 pt-6 print:pt-0" data-activities-page>
            <div className="flex items-baseline justify-between border-b-2 border-primary pb-1">
              <h2 className="text-base font-bold">سجل الفعاليات</h2>
              <p className="text-[12px]">
                {m.fullName}
                {m.partyCode && (
                  <>
                    {" "}
                    — كود الحزب: <span dir="ltr" className="font-mono">{m.partyCode}</span>
                  </>
                )}
              </p>
            </div>
            <p className="text-[11px] text-neutral-600">
              إجمالي الفعاليات: {formatNumber(m.activitySummary.total)}
              {m.activitySummary.total > m.activities.length && ` (تُعرض أحدث ${formatNumber(m.activities.length)})`}
            </p>
            {m.activities.length > 0 ? (
              <table className="w-full border-collapse border border-neutral-400 text-[11px]">
                <thead className="bg-neutral-100 print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]">
                  <tr>
                    {["م", "التاريخ", "العنوان", "النوع", "المكان", "الدور"].map((h) => (
                      <th key={h} className="border-b border-neutral-400 px-1.5 py-1 text-start font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {m.activities.map((a, i) => (
                    <tr key={a.id} className="break-inside-avoid border-b border-neutral-300">
                      <td className="px-1.5 py-[3px]">{formatNumber(i + 1)}</td>
                      <td className="whitespace-nowrap px-1.5 py-[3px]">{formatDate(a.date)}</td>
                      <td className="px-1.5 py-[3px]">{a.title}{a.cancelled && " (ملغاة)"}</td>
                      <td className="px-1.5 py-[3px]">{ACTIVITY_TYPE_LABELS[a.type]}</td>
                      <td className="px-1.5 py-[3px]">{a.place ?? "—"}</td>
                      <td className="px-1.5 py-[3px]">{PARTICIPATION_LABELS[a.role]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-[12px]">لم يشارك العضو في فعاليات بعد.</p>
            )}
          </section>
        )}
      </article>
      </div>
    </div>
  );
}
