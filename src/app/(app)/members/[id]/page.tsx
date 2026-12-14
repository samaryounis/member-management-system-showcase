import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Pencil, Printer } from "lucide-react";
import type { ActivityType } from "@prisma/client";
import { NativeSelect } from "@/components/common/form-field";
import { CorrectionRequestDialog } from "@/components/members/correction-dialogs";
import { IdCardImages } from "@/components/members/id-card-images";
import { MemberAvatar } from "@/components/members/member-avatar";
import { MemberStatusButton, NationalIdReveal, SavedToast } from "@/components/members/member-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { GOVERNORATE_NAME } from "@/lib/constants";
import { todayInCairo } from "@/lib/dates";
import {
  ACTIVITY_TYPE_LABELS,
  ATTACHMENT_FIELDS,
  ATTACHMENT_LABELS,
  changeValueLabel,
  CONSENT_METHOD_LABELS,
  CORRECTION_STATUS_LABELS,
  EDUCATION_LABELS,
  FORM_TYPE_LABELS,
  GENDER_LABELS,
  MARITAL_LABELS,
  MEMBER_FIELD_LABELS,
  MILITARY_LABELS,
  OCCUPATION_FIELDS,
  OCCUPATION_LABELS,
  PARTICIPATION_LABELS,
  NO_CENTER_LABEL,
} from "@/lib/member-labels";
import { hasPermission } from "@/lib/permissions";
import { firstValue } from "@/lib/url-values";
import { requirePermission } from "@/server/auth";
import { withRecordAccess } from "@/server/page-access";
import { getMemberFile } from "@/server/members/queries";
import { SECRETARIAT_LABEL } from "@/lib/secretariat";

export const metadata: Metadata = { title: "ملف العضو" };

type Search = { atype?: string | string[]; ayear?: string | string[] };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-dashed py-2 last:border-0 sm:flex-row sm:gap-4">
      <dt className="text-sm text-muted-foreground [overflow-wrap:anywhere] sm:w-40 sm:shrink-0">{label}</dt>
      <dd className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{children ?? "—"}</dd>
    </div>
  );
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Card className="shadow-card">
      <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
        <CardTitle className="text-base">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const years = (n: number) => `${formatNumber(n)} ${n >= 3 && n <= 10 ? "سنوات" : "سنة"}`;

export default async function MemberFilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const user = await requirePermission("member.view");
  const { id } = await params;
  const sp = await searchParams;
  const typeParam = firstValue(sp.atype) ?? "";
  const yearParam = firstValue(sp.ayear) ?? "";
  const atype = Object.hasOwn(ACTIVITY_TYPE_LABELS, typeParam) ? (typeParam as ActivityType) : undefined;
  const ayear = /^(19|20)[0-9]{2}$/.test(yearParam) ? Number(yearParam) : undefined;
  const m = await withRecordAccess(getMemberFile(user, id, { type: atype, year: ayear }));

  const can = {
    write: hasPermission(user, "member.write"),
    status: hasPermission(user, "member.setStatus"),
    reveal: hasPermission(user, "nationalId.reveal"),
    idCardImages: hasPermission(user, "member.viewIdCardImages"),
    log: hasPermission(user, "member.viewChangeLog"),
    correction: hasPermission(user, "correction.create"),
    phone: hasPermission(user, "member.viewPhone"),
    notes: hasPermission(user, "member.viewNotes"),
  };
  const occFields = OCCUPATION_FIELDS[m.occupationStatus];
  const today = todayInCairo();

  return (
    <div className="space-y-6">
      <SavedToast />
      <Link href="/members" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary">
        <ArrowLeft className="h-4 w-4 rotate-180" aria-hidden />
        الأعضاء
      </Link>

      {/* 1. Header card */}
      <Card className="shadow-card">
        <CardContent className="flex flex-col gap-6 pt-6 sm:flex-row sm:items-start">
          <MemberAvatar memberId={m.id} name={m.fullName} hasPhoto={m.hasPhoto} className="h-32 w-32 shrink-0" />
          <div className="min-w-0 flex-1 space-y-3 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">{m.fullName}</h1>
              {m.status === "ACTIVE" ? <Badge variant="success">نشط</Badge> : <Badge variant="neutral">غير نشط</Badge>}
              <Badge variant="outline">استمارة {FORM_TYPE_LABELS[m.formType]}</Badge>
              {!m.consentDate && <Badge variant="warning">الموافقة غير مسجلة</Badge>}
              {m.openCorrection && <Badge variant="destructive">طلب تصحيح مفتوح</Badge>}
            </div>
            <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <div>
                <dt className="inline text-muted-foreground">كود الحزب: </dt>
                <dd dir="ltr" className="inline font-mono font-semibold" data-party-code>
                  {m.partyCode ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">المنصب: </dt>
                <dd className="inline font-medium">{m.position}</dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">المركز: </dt>
                <dd className="inline font-medium">
                  {m.center ?? NO_CENTER_LABEL}
                  {m.partyUnit ? ` — ${m.partyUnit}` : ""}
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2 pt-1">
              {can.write && (
                <Button asChild size="sm">
                  <Link href={`/members/${m.id}/edit`}>
                    <Pencil className="h-4 w-4" aria-hidden />
                    تعديل
                  </Link>
                </Button>
              )}
              <Button asChild variant="outline" size="sm">
                <Link href={`/members/${m.id}/print`} prefetch={false}>
                  <Printer className="h-4 w-4" aria-hidden />
                  طباعة الاستمارة
                </Link>
              </Button>
              {can.status && <MemberStatusButton memberId={m.id} status={m.status} />}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        {/* Sections in the order of the official paper form (SPEC §5) */}
        <Section title="البيانات الشخصية">
          <dl>
            <Field label="تاريخ الميلاد">{formatDate(m.birthDate)}</Field>
            <Field label="السن">{years(m.age)}</Field>
            <Field label="النوع">{GENDER_LABELS[m.gender]}</Field>
            {can.phone && (
              <>
                <Field label="رقم الموبايل">
                  <span dir="ltr">{m.phone}</span>
                </Field>
                <Field label="رقم آخر / واتساب">{m.phone2 ? <span dir="ltr">{m.phone2}</span> : null}</Field>
                <Field label="البريد الإلكتروني">{m.email ? <span dir="ltr">{m.email}</span> : null}</Field>
              </>
            )}
            {/* محل الإقامة (personal origin); the party center is under البيانات الحزبية */}
            <Field label="المحافظة">{m.origin.governorate}</Field>
            <Field label="المركز / القسم">{m.origin.district}</Field>
            <Field label="القرية">{m.origin.village}</Field>
            <Field label="العنوان">{m.address}</Field>
          </dl>
        </Section>

        <Section title="البطاقة">
          <dl>
            <Field label="الرقم القومي">
              <NationalIdReveal memberId={m.id} masked={m.maskedNationalId} canReveal={can.reveal} />
            </Field>
            {m.idCard && (
              <>
                <Field label="تاريخ الصدور">{m.idCard.issueDate ? formatDate(m.idCard.issueDate) : null}</Field>
                <Field label="تاريخ الانتهاء">
                  {m.idCard.expiryDate ? (
                    <>
                      {formatDate(m.idCard.expiryDate)}
                      {m.idCard.expiryDate < today && <Badge variant="warning" className="ms-2">منتهية</Badge>}
                    </>
                  ) : null}
                </Field>
                <Field label="صورة البطاقة">
                  <IdCardImages memberId={m.id} images={m.idCard.images} canView={can.idCardImages} />
                </Field>
              </>
            )}
          </dl>
        </Section>

        <Section title="البيانات الحزبية">
          <dl>
            <Field label="المحافظة">{GOVERNORATE_NAME}</Field>
            <Field label="المركز">{m.center ?? NO_CENTER_LABEL}</Field>
            <Field label="الوحدة الحزبية">{m.partyUnit}</Field>
            <Field label="كود الحزب">
              {m.partyCode ? (
                <span dir="ltr" className="font-mono">
                  {m.partyCode}
                </span>
              ) : null}
            </Field>
            <Field label="المنصب الحزبي">{m.position}</Field>
            <Field label={SECRETARIAT_LABEL}>{m.committee}</Field>
            {m.committee && <Field label="الدور في الأمانة">{m.committeeRole}</Field>}
            <Field label="تاريخ الانضمام">{formatDate(m.joinDate)}</Field>
            <Field label="مدة العضوية">{years(m.membershipYears)}</Field>
            <Field label="حالة العضوية">{m.status === "ACTIVE" ? "نشط" : "غير نشط"}</Field>
            {can.notes && <Field label="ملاحظات">{m.notes ? <span className="whitespace-pre-line">{m.notes}</span> : null}</Field>}
          </dl>
        </Section>

        <Section title="التعليم">
          <dl>
            <Field label="الحالة المهنية">{OCCUPATION_LABELS[m.occupationStatus]}</Field>
            <Field label="المؤهل الدراسي">{m.educationLevel ? EDUCATION_LABELS[m.educationLevel] : null}</Field>
            {occFields.includes("university") && <Field label="الجامعة">{m.university}</Field>}
            {occFields.includes("faculty") && <Field label="الكلية">{m.faculty}</Field>}
            {occFields.includes("academicYear") && <Field label="الفرقة الدراسية">{m.academicYear ? formatNumber(m.academicYear) : null}</Field>}
            {occFields.includes("graduationYear") && (
              <Field label="سنة التخرج">{m.graduationYear ? m.graduationYear.toLocaleString("ar-EG", { useGrouping: false }) : null}</Field>
            )}
            {occFields.includes("qualification") && <Field label="المؤهل">{m.qualification}</Field>}
            <Field label="الدرجات العلمية الأعلى">{m.higherDegrees ? <span className="whitespace-pre-line">{m.higherDegrees}</span> : null}</Field>
          </dl>
        </Section>

        <Section title="الحالة الاجتماعية والخدمة العسكرية">
          <dl>
            <Field label="الحالة الاجتماعية">{m.maritalStatus ? MARITAL_LABELS[m.maritalStatus] : null}</Field>
            <Field label="الخدمة العسكرية">
              {m.gender === "FEMALE" ? <span className="text-muted-foreground">لا تنطبق</span> : m.militaryStatus ? MILITARY_LABELS[m.militaryStatus] : null}
            </Field>
          </dl>
        </Section>

        <Section title="بيانات العمل">
          {occFields.includes("jobTitle") ? (
            <dl>
              <Field label="الوظيفة">{m.jobTitle}</Field>
              <Field label="جهة العمل">{m.employer}</Field>
              <Field label="عنوان جهة العمل">{m.employerAddress}</Field>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">لا تنطبق على الحالة المهنية «{OCCUPATION_LABELS[m.occupationStatus]}».</p>
          )}
        </Section>

        <Section title="الخبرات السياسية">
          <dl>
            <Field label="عضوية حزب سابق">{m.previousParty ? "نعم" : "لا"}</Field>
            {m.previousParty && (
              <>
                <Field label="اسم الحزب">{m.previousParty.name}</Field>
                <Field label="الموقع التنظيمي">{m.previousParty.position}</Field>
                <Field label="تاريخ الانضمام">{m.previousParty.joinDate ? formatDate(m.previousParty.joinDate) : null}</Field>
                <Field label="تاريخ انتهاء العضوية">{m.previousParty.endDate ? formatDate(m.previousParty.endDate) : null}</Field>
              </>
            )}
            <Field label="عضوية البرلمان">{m.parliament ? "نعم" : "لا"}</Field>
            {m.parliament && (
              <>
                <Field label="الدائرة الانتخابية">{m.parliament.district}</Field>
                <Field label="الفصل التشريعي">{m.parliament.term}</Field>
              </>
            )}
          </dl>
        </Section>

        <Section title="عضوية النقابات">
          {m.syndicates.length === 0 ? (
            <p className="text-sm text-muted-foreground">لا توجد.</p>
          ) : (
            <dl>
              {m.syndicates.map((s, i) => (
                <Field key={i} label={s.institutionName}>
                  {s.membershipNumber ? (
                    <>
                      رقم العضوية: <span dir="ltr">{s.membershipNumber}</span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">بدون رقم عضوية</span>
                  )}
                </Field>
              ))}
            </dl>
          )}
        </Section>

        <Section title="الأوسمة والجوائز">
          <dl>
            <Field label="أوسمة أو جوائز">{m.award ? "نعم" : "لا"}</Field>
            {m.award && (
              <>
                <Field label="جهة المنح">{m.award.body}</Field>
                <Field label="التاريخ">{m.award.date ? formatDate(m.award.date) : null}</Field>
              </>
            )}
          </dl>
        </Section>

        <Section title="رسوم العضوية والمرفقات">
          <dl>
            {m.fee && (
              <>
                <Field label="قيمة الرسوم">{m.fee.amount !== null ? `${formatNumber(m.fee.amount)} جنيه` : null}</Field>
                <Field label="تاريخ السداد">{m.fee.paidDate ? formatDate(m.fee.paidDate) : null}</Field>
                <Field label="رقم الإيصال">{m.fee.receiptNumber ? <span dir="ltr">{m.fee.receiptNumber}</span> : null}</Field>
              </>
            )}
            {ATTACHMENT_FIELDS.map((f) => (
              <Field key={f} label={ATTACHMENT_LABELS[f]}>
                {m.attachments[f] ? <Badge variant="success">مستلمة</Badge> : <span className="text-muted-foreground">غير مستلمة</span>}
              </Field>
            ))}
          </dl>
        </Section>

        <Section title="الإقرار">
          <dl>
            <Field label="إقرار العضو">
              {m.consentDate ? (
                <>
                  {formatDate(m.consentDate)} — {CONSENT_METHOD_LABELS[m.consentMethod!]}
                  {m.consentRecordedBy && <span className="text-muted-foreground"> (سجّله {m.consentRecordedBy})</span>}
                </>
              ) : (
                <span className="text-brand-gold-text">غير مسجل</span>
              )}
            </Field>
          </dl>
        </Section>

        {/* 7. Center moves */}
        <Section title="تاريخ النقل بين المراكز">
          {m.moves.length === 0 ? (
            <p className="text-sm text-muted-foreground">لم يتم نقل العضو منذ تسجيله.</p>
          ) : (
            <ol className="space-y-4 border-s-2 border-primary-soft ps-4">
              {m.moves.map((mv) => (
                <li key={mv.id} className="relative">
                  <span className="absolute -start-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-primary" aria-hidden />
                  <p className="text-sm font-medium">
                    {mv.fromCenter?.name ?? NO_CENTER_LABEL}
                    {mv.fromPartyUnit ? ` (${mv.fromPartyUnit.name})` : ""} ← {mv.toCenter?.name ?? NO_CENTER_LABEL}
                    {mv.toPartyUnit ? ` (${mv.toPartyUnit.name})` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(mv.movedAt)} — بواسطة {mv.movedBy.fullName}
                  </p>
                  {mv.reason && <p className="mt-1 text-sm [overflow-wrap:anywhere]">السبب: {mv.reason}</p>}
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>

      {/* 5. Activities */}
      <Section title="الفعاليات والمؤتمرات">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              ["إجمالي الفعاليات", formatNumber(m.activitySummary.total)],
              ["مؤتمرات", formatNumber(m.activitySummary.conferences)],
              ["فعاليات", formatNumber(m.activitySummary.events)],
              ["آخر حضور", formatDate(m.activitySummary.lastDate)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border bg-background px-4 py-2">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="font-semibold">{value}</p>
              </div>
            ))}
          </div>
          {m.activitySummary.total > 0 && (
            <form method="get" className="flex flex-wrap items-end gap-2">
              <NativeSelect name="atype" defaultValue={atype ?? ""} aria-label="نوع الفعالية" className="w-40">
                <option value="">كل الأنواع</option>
                {Object.entries(ACTIVITY_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect name="ayear" defaultValue={ayear ? String(ayear) : ""} aria-label="السنة" className="w-32">
                <option value="">كل السنوات</option>
                {m.activitySummary.years.map((y) => (
                  <option key={y} value={y}>
                    {y.toLocaleString("ar-EG", { useGrouping: false })}
                  </option>
                ))}
              </NativeSelect>
              <Button type="submit" variant="outline" size="sm" className="h-9">
                تصفية
              </Button>
            </form>
          )}
          {m.activities.length > 0 ? (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>التاريخ</TableHead>
                    <TableHead>العنوان</TableHead>
                    <TableHead>النوع</TableHead>
                    <TableHead>المكان</TableHead>
                    <TableHead>الدور</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {m.activities.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="whitespace-nowrap">{formatDate(a.date)}</TableCell>
                      <TableCell className="font-medium">
                        {a.canOpen ? (
                          <Link href={`/activities/${a.id}`} className="text-primary hover:underline">
                            {a.title}
                          </Link>
                        ) : (
                          a.title
                        )}
                        {a.cancelled && (
                          <Badge variant="neutral" className="ms-2">
                            ملغاة
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>{ACTIVITY_TYPE_LABELS[a.type]}</TableCell>
                      <TableCell className="text-muted-foreground">{a.place ?? "—"}</TableCell>
                      <TableCell>{PARTICIPATION_LABELS[a.role]}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{m.activitySummary.total ? "لا توجد فعاليات مطابقة للتصفية." : "لم يشارك العضو في فعاليات بعد."}</p>
          )}
        </div>
      </Section>

      {/* 8. Correction requests */}
      <Section title="طلبات تصحيح البيانات" action={can.correction ? <CorrectionRequestDialog memberId={m.id} /> : undefined}>
        {m.corrections.length === 0 ? (
          <p className="text-sm text-muted-foreground">لا توجد طلبات تصحيح.</p>
        ) : (
          <ul className="divide-y">
            {m.corrections.map((c) => (
              <li key={c.id} className="space-y-1 py-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge variant={c.status === "OPEN" ? "destructive" : c.status === "DONE" ? "success" : "neutral"}>
                    {CORRECTION_STATUS_LABELS[c.status]}
                  </Badge>
                  <span className="text-muted-foreground">
                    {formatDateTime(c.requestedAt)} — سجّله {c.requestedBy.fullName}
                  </span>
                </div>
                {c.description && <p className="whitespace-pre-line text-sm [overflow-wrap:anywhere]">{c.description}</p>}
                {c.handledBy && (
                  <p className="text-xs text-muted-foreground">
                    {CORRECTION_STATUS_LABELS[c.status]} بواسطة {c.handledBy.fullName} في {formatDateTime(c.handledAt)}
                    {c.handlingNote ? ` — ${c.handlingNote}` : ""}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* 6. Change log (Super/Org Admin) */}
      {can.log && m.changeLog && (
        <Section title="سجل التعديلات">
          <p className="mb-3 text-sm text-muted-foreground">
            أُنشئ السجل في {formatDateTime(m.createdAt)}
            {m.createdBy ? ` بواسطة ${m.createdBy}` : ""}.
          </p>
          {m.changeLog.length === 0 ? (
            <p className="text-sm text-muted-foreground">لا توجد تعديلات بعد الإنشاء.</p>
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>التاريخ</TableHead>
                    <TableHead>المستخدم</TableHead>
                    <TableHead>الحقل</TableHead>
                    <TableHead>التغيير</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {m.changeLog.map((c) => (
                    <TableRow key={c.id} data-change-row>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatDateTime(c.changedAt)}</TableCell>
                      <TableCell className="text-sm">{c.changedBy.fullName}</TableCell>
                      <TableCell className="text-sm font-medium">{MEMBER_FIELD_LABELS[c.field] ?? c.field}</TableCell>
                      <TableCell className="text-sm">
                        {c.oldValue === null && c.newValue === null ? (
                          <span className="text-muted-foreground">تم التعديل</span>
                        ) : (
                          <>
                            <span className="text-muted-foreground line-through">{changeValueLabel(c.field, c.oldValue)}</span>
                            {" ← "}
                            <span className="font-medium">{changeValueLabel(c.field, c.newValue)}</span>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Section>
      )}
    </div>
  );
}
