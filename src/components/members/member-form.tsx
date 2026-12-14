"use client";

import { startTransition, useActionState, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { AlertCircle, AlertTriangle, ImagePlus, Plus, Save, Trash2, UserPlus, X } from "lucide-react";
import { FormField, NativeSelect } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { GOVERNORATE_NAME, PARTY_CODE_EXAMPLE, PARTY_CODE_HINT } from "@/lib/constants";
import { todayInCairo, toIsoDate, yearsBetween } from "@/lib/dates";
import { formatDate, formatNumber } from "@/lib/format";
import {
  ATTACHMENT_FIELDS,
  ATTACHMENT_LABELS,
  CONSENT_METHOD_LABELS,
  CONSENT_METHODS,
  EDUCATION_LABELS,
  EDUCATION_LEVELS,
  FORM_TYPE_LABELS,
  FORM_TYPES,
  GENDER_LABELS,
  ID_CARD_FIELDS,
  ID_CARD_SIDES,
  MARITAL_LABELS,
  MARITAL_STATUSES,
  MILITARY_LABELS,
  MILITARY_STATUSES,
  NO_CENTER_LABEL,
  OCCUPATION_FIELDS,
  OCCUPATION_LABELS,
  OCCUPATION_STATUSES,
  type IdCardSide,
  type OccupationStatus,
} from "@/lib/member-labels";
import { NATIONAL_ID_ERROR_MESSAGES, parseNationalId, type Gender } from "@/lib/national-id";
import {
  SECRETARIAT_GOVERNORATE,
  SECRETARIAT_GOVERNORATE_LABEL,
  SECRETARIAT_LABEL,
  secretariatBothNames,
  secretariatLabel,
} from "@/lib/secretariat";
import { MAX_SYNDICATES, ORIGIN_DISTRICT_OTHER, type MemberFormField, type SyndicateData } from "@/lib/validation/member";
import { createMemberAction, updateMemberAction, type MemberFormState } from "@/server/members/actions";
import type { FormOptions } from "@/server/members/queries";
import { IdCardUpload } from "./id-card-upload";

const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp";
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const initial: MemberFormState = { status: "idle" };

/** One numbered section, in the order of the official paper form (SPEC §5). */
function Section({ n, title, children, note }: { n: number; title: string; children: React.ReactNode; note?: string }) {
  return (
    <Card className="shadow-card">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-soft text-xs text-primary">{formatNumber(n)}</span>
          {title}
        </CardTitle>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">{children}</CardContent>
    </Card>
  );
}

/** نعم / لا as two radios (FormData gets "yes" or "no"). */
function YesNo({ name, label, value, onChange }: { name: string; label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <fieldset className="sm:col-span-2">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="flex gap-6 text-sm">
        {([true, false] as const).map((v) => (
          <label key={String(v)} className="flex items-center gap-2">
            <input
              type="radio"
              name={name}
              value={v ? "yes" : "no"}
              checked={value === v}
              onChange={() => onChange(v)}
              className="h-4 w-4 accent-[hsl(var(--primary))]"
            />
            {v ? "نعم" : "لا"}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface SyndicateRow extends SyndicateData {
  key: number;
}

export function MemberForm({
  mode,
  memberId,
  values = {},
  options,
  maskedNationalId,
  hasConsent = false,
  originalCenterId,
  defaultCenterId,
  currentGender,
  syndicates: initialSyndicates = [],
  canFee = false,
  idCardImages = { front: false, back: false },
  version = "",
}: {
  mode: "create" | "edit";
  memberId?: string;
  values?: Partial<Record<MemberFormField, string>>;
  options: FormOptions;
  /** edit: shown as a hint, the field itself stays empty (= keep) */
  maskedNationalId?: string;
  hasConsent?: boolean;
  /** edit: the stored party center (null = أمانة المحافظة) */
  originalCenterId?: number | null;
  defaultCenterId?: number;
  /** edit: the stored gender (military service is recorded for males only) */
  currentGender?: Gender;
  syndicates?: SyndicateData[];
  /** Super Admin / Org Admin: the membership fee fields are shown and saved. */
  canFee?: boolean;
  /** edit: which ID card sides are already stored */
  idCardImages?: Record<IdCardSide, boolean>;
  /** edit: fingerprint of the stored data this page was opened with */
  version?: string;
}) {
  const action = useMemo(() => {
    const save = mode === "create" ? createMemberAction : updateMemberAction.bind(null, memberId!);
    return async (prev: MemberFormState, fd: FormData): Promise<MemberFormState> => {
      try {
        return await save(prev, fd);
      } catch (e) {
        unstable_rethrow(e); // the redirect to the member file after a successful save
        return { status: "error", error: "تعذر الاتصال بالنظام. ما كتبته ما زال هنا: تأكد من الاتصال ثم اضغط حفظ مرة أخرى." };
      }
    };
  }, [mode, memberId]);
  const [state, dispatch, pending] = useActionState(action, initial);
  // The first one: a refresh of the page data (after a photo change) must not hide somebody else's edit.
  const [openedVersion] = useState(version);
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  // Party center: "" = أمانة المحافظة (only offered to users who see all centers).
  const [centerId, setCenterId] = useState(
    values.centerId ??
      (defaultCenterId ? String(defaultCenterId) : !options.allowNoCenter && options.centers.length === 1 ? String(options.centers[0]!.id) : ""),
  );
  const [partyUnitId, setPartyUnitId] = useState(values.partyUnitId ?? "");
  // Secretariat: level and role are asked only with a secretariat (disabled selects are not sent).
  const [committeeId, setCommitteeId] = useState(values.committeeId ?? "");
  const [committeeLevel, setCommitteeLevel] = useState(values.committeeLevel ?? "");
  const [committeeRoleId, setCommitteeRoleId] = useState(values.committeeRoleId ?? "");
  const committee = options.committees.find((c) => String(c.id) === committeeId);
  // Personal origin: governorate defaults to أسيوط on a new member.
  const [originGov, setOriginGov] = useState(
    values.originGovernorateId ?? String(options.originGovernorates.find((g) => g.name === GOVERNORATE_NAME)?.id ?? ""),
  );
  const [originDistrict, setOriginDistrict] = useState(values.originDistrictId ?? "");
  const [occupation, setOccupation] = useState<OccupationStatus | "">((values.occupationStatus as OccupationStatus) ?? "");
  const [nationalId, setNationalId] = useState("");
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [prevParty, setPrevParty] = useState(values.hasPreviousParty === "yes");
  const [parliament, setParliament] = useState(values.wasParliamentMember === "yes");
  const [awards, setAwards] = useState(values.hasAwards === "yes");
  const [cardPicked, setCardPicked] = useState({ front: false, back: false });
  const [idCopy, setIdCopy] = useState(values.attIdCopy === "on");
  const bothCardSides = ID_CARD_SIDES.every((s) => idCardImages[s] || cardPicked[s]);
  const nextKey = useRef(initialSyndicates.length);
  const [syndicates, setSyndicates] = useState<SyndicateRow[]>(() => initialSyndicates.map((s, i) => ({ ...s, key: i })));

  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const units = options.partyUnits.filter((u) => String(u.centerId) === centerId);
  const districts = options.originDistricts.filter((d) => String(d.governorateId) === originGov);
  const showField = (f: string) => !!occupation && OCCUPATION_FIELDS[occupation].includes(f);
  const centerChanged = mode === "edit" && originalCenterId !== undefined && centerId !== (originalCenterId === null ? "" : String(originalCenterId));
  const unitChanged = mode === "edit" && partyUnitId !== (values.partyUnitId ?? "");
  const today = toIsoDate(todayInCairo());

  const idPreview = useMemo(() => {
    if (nationalId.replace(/\s/g, "").length < 14) return null;
    return parseNationalId(nationalId);
  }, [nationalId]);
  // Gender for the military-service field: from the typed national ID, else the stored one (edit).
  const gender: Gender | null = idPreview?.ok ? idPreview.id.gender : (currentGender ?? null);

  useEffect(() => {
    if (state.status !== "idle") errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [state]);
  useEffect(() => () => void (photoPreview && URL.revokeObjectURL(photoPreview)), [photoPreview]);

  // Manual dispatch (not <form action>) so React doesn't reset the fields after a failed save.
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => dispatch(fd));
  }

  const err = (f: MemberFormField) => errors[f];
  const inv = (f: MemberFormField) => ({ "aria-invalid": !!errors[f], "aria-describedby": errors[f] ? `${f}-error` : undefined });
  const dateInput = (f: MemberFormField, max?: string) => <Input id={f} name={f} type="date" max={max} defaultValue={values[f]} {...inv(f)} />;
  const textInput = (f: MemberFormField, maxLength: number) => <Input id={f} name={f} maxLength={maxLength} defaultValue={values[f]} {...inv(f)} />;
  const ltrInput = (f: MemberFormField, maxLength: number, inputMode?: "numeric" | "decimal" | "tel") => (
    <Input id={f} name={f} dir="ltr" inputMode={inputMode} maxLength={maxLength} defaultValue={values[f]} className="text-left" {...inv(f)} />
  );

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-6" noValidate>
      {mode === "edit" && <input type="hidden" name="version" value={openedVersion} />}
      <div ref={errorRef}>
        {state.status === "error" && (
          <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-primary-soft p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <div className="space-y-1">
              <p>{state.error}</p>
              {state.link && (
                <Link href={state.link.href} className="font-semibold underline underline-offset-4" target="_blank">
                  {state.link.label}
                </Link>
              )}
            </div>
          </div>
        )}
        {state.status === "duplicateName" && (
          <div role="alert" className="space-y-3 rounded-md border border-brand-gold/60 bg-brand-gold-soft p-4 text-sm text-brand-gold-text">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" aria-hidden />
              يوجد عضو بنفس الاسم في نفس المركز
            </p>
            <ul className="list-inside list-disc">
              {state.matches.map((m) => (
                <li key={m.id}>
                  <Link href={`/members/${m.id}`} target="_blank" className="underline underline-offset-4">
                    {m.partyCode ? `كود ${m.partyCode}` : "عضو بدون كود حزب"}
                  </Link>
                </li>
              ))}
            </ul>
            <label className="flex items-center gap-2 font-medium text-foreground">
              <Checkbox name="confirmDuplicateName" />
              تأكدت أنه شخص مختلف، احفظ على أي حال
            </label>
          </div>
        )}
      </div>

      {/* Form type: the أول مرة / تجديد boxes at the top of the paper form */}
      <Card className="shadow-card">
        <CardContent className="pt-6">
          <fieldset aria-describedby={errors.formType ? "formType-error" : undefined}>
            <legend className="mb-1.5 text-sm font-medium">
              نوع الاستمارة
              <span className="ms-0.5 text-primary" aria-hidden>
                *
              </span>
            </legend>
            <div className="flex gap-6 text-sm">
              {FORM_TYPES.map((t) => (
                <label key={t} className="flex items-center gap-2">
                  <input type="radio" name="formType" value={t} defaultChecked={values.formType === t} className="h-4 w-4 accent-[hsl(var(--primary))]" />
                  {FORM_TYPE_LABELS[t]}
                </label>
              ))}
            </div>
            {errors.formType && (
              <p id="formType-error" className="mt-1 text-xs text-destructive">
                {errors.formType}
              </p>
            )}
          </fieldset>
        </CardContent>
      </Card>

      {/* 1. Personal data */}
      <Section n={1} title="البيانات الشخصية">
        <FormField id="fullName" label="الاسم رباعي" required error={err("fullName")} className="sm:col-span-2">
          <Input id="fullName" name="fullName" defaultValue={values.fullName} maxLength={120} autoComplete="off" {...inv("fullName")} />
        </FormField>
        <FormField id="phone" label="رقم الموبايل" required error={err("phone")}>
          {ltrInput("phone", 16, "tel")}
        </FormField>
        <FormField id="phone2" label="رقم آخر / واتساب" error={err("phone2")}>
          {ltrInput("phone2", 16, "tel")}
        </FormField>
        <FormField id="email" label="البريد الإلكتروني" error={err("email")}>
          <Input id="email" name="email" type="email" dir="ltr" maxLength={120} defaultValue={values.email} className="text-left" autoComplete="off" {...inv("email")} />
        </FormField>
        {/* محل الإقامة — where the member is from (any governorate). The party side is in section 3. */}
        <FormField id="originGovernorateId" label="المحافظة" required error={err("originGovernorateId")}>
          <NativeSelect
            id="originGovernorateId"
            name="originGovernorateId"
            value={originGov}
            onChange={(e) => {
              setOriginGov(e.target.value);
              setOriginDistrict(""); // units belong to one governorate
            }}
            {...inv("originGovernorateId")}
          >
            <option value="">اختر المحافظة</option>
            {options.originGovernorates.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="originDistrictId" label="المركز / القسم" required error={err("originDistrictId")} hint={!originGov ? "اختر المحافظة أولًا" : undefined}>
          <NativeSelect
            id="originDistrictId"
            name="originDistrictId"
            value={originDistrict}
            onChange={(e) => setOriginDistrict(e.target.value)}
            disabled={!originGov}
            {...inv("originDistrictId")}
          >
            <option value="">اختر المركز / القسم</option>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
            <option value={ORIGIN_DISTRICT_OTHER}>أخرى</option>
          </NativeSelect>
        </FormField>
        {originDistrict === ORIGIN_DISTRICT_OTHER && (
          <FormField id="originDistrictOther" label="اسم المركز / القسم" required error={err("originDistrictOther")} hint="حتى ١٠٠ حرف.">
            {textInput("originDistrictOther", 100)}
          </FormField>
        )}
        <FormField id="originVillage" label="القرية" error={err("originVillage")} hint="اختياري — حتى ١٠٠ حرف.">
          {textInput("originVillage", 100)}
        </FormField>
        <FormField id="address" label="العنوان" error={err("address")} className="sm:col-span-2">
          {textInput("address", 200)}
        </FormField>

        {mode === "create" && (
          <FormField
            id="photo"
            label="الصورة الشخصية (٤×٦)"
            error={photoError ?? err("photo" as MemberFormField)}
            hint="اختياري. JPEG أو PNG أو WebP، حتى ٣ ميجابايت."
            className="sm:col-span-2"
          >
            <div className="flex items-center gap-4">
              {photoPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoPreview} alt="معاينة الصورة" className="h-24 w-20 rounded-lg border object-cover" />
              ) : (
                <div className="flex h-24 w-20 items-center justify-center rounded-lg border border-dashed text-muted-foreground">
                  <ImagePlus className="h-6 w-6" aria-hidden />
                </div>
              )}
              <div className="flex items-center gap-2">
                <Input
                  id="photo"
                  name="photo"
                  type="file"
                  accept={PHOTO_ACCEPT}
                  className="max-w-64"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    setPhotoError(null);
                    if (photoPreview) URL.revokeObjectURL(photoPreview);
                    setPhotoPreview(null);
                    if (!f) return;
                    if (f.size > MAX_PHOTO_BYTES || !PHOTO_ACCEPT.split(",").includes(f.type)) {
                      setPhotoError("الصورة يجب أن تكون JPEG أو PNG أو WebP وحجمها حتى ٣ ميجابايت");
                      e.target.value = "";
                      return;
                    }
                    setPhotoPreview(URL.createObjectURL(f));
                  }}
                />
                {photoPreview && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="إزالة الصورة"
                    onClick={() => {
                      const input = formRef.current?.elements.namedItem("photo") as HTMLInputElement | null;
                      if (input) input.value = "";
                      URL.revokeObjectURL(photoPreview);
                      setPhotoPreview(null);
                    }}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </FormField>
        )}
      </Section>

      {/* 2. ID card */}
      <Section n={2} title="البطاقة" note="صور البطاقة تُحفظ مشفرة، ويعرضها مدير النظام ومسؤول التنظيم فقط، ولا تُطبع ولا تُصدَّر. تواريخ البطاقة لا تظهر لمستخدمي القراءة فقط.">
        <FormField
          id="nationalId"
          label="الرقم القومي"
          required={mode === "create"}
          className="sm:col-span-2"
          error={err("nationalId") ?? (idPreview && !idPreview.ok ? NATIONAL_ID_ERROR_MESSAGES[idPreview.error] : undefined)}
          hint={
            idPreview?.ok ? (
              <span className="text-brand-green">
                {GENDER_LABELS[idPreview.id.gender]} · مواليد {formatDate(idPreview.id.birthDate)} ·{" "}
                {formatNumber(yearsBetween(idPreview.id.birthDate, todayInCairo()))} سنة · {idPreview.id.governorateName}
              </span>
            ) : mode === "edit" ? (
              <>
                الحالي: <span dir="ltr">{maskedNationalId}</span> — اتركه فارغًا للإبقاء عليه
              </>
            ) : (
              "١٤ رقمًا. تاريخ الميلاد والنوع يُحسبان منه تلقائيًا."
            )
          }
        >
          <Input
            id="nationalId"
            name="nationalId"
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            value={nationalId}
            onChange={(e) => setNationalId(e.target.value)}
            className="text-left font-mono"
            {...inv("nationalId")}
          />
        </FormField>
        <FormField id="idIssueDate" label="تاريخ الصدور" error={err("idIssueDate")}>
          {dateInput("idIssueDate", today)}
        </FormField>
        <FormField id="idExpiryDate" label="تاريخ الانتهاء" error={err("idExpiryDate")} hint="يجب أن يكون بعد تاريخ الصدور.">
          {dateInput("idExpiryDate")}
        </FormField>
        {ID_CARD_SIDES.map((side) => (
          <IdCardUpload
            key={side}
            side={side}
            stored={idCardImages[side]}
            error={(errors as Record<string, string | undefined>)[ID_CARD_FIELDS[side]]}
            onPicked={(picked) => setCardPicked((p) => ({ ...p, [side]: picked }))}
          />
        ))}
      </Section>

      {/* 3. Party data */}
      <Section n={3} title="البيانات الحزبية">
        <FormField id="partyGovernorate" label="المحافظة" hint="ثابتة: أمانة الحزب بمحافظة أسيوط.">
          <Input id="partyGovernorate" value={GOVERNORATE_NAME} readOnly disabled />
        </FormField>
        <FormField
          id="centerId"
          label="المركز"
          required={!options.allowNoCenter}
          error={err("centerId")}
          hint={options.allowNoCenter ? `اتركه فارغًا لعضو على مستوى ${NO_CENTER_LABEL}.` : undefined}
        >
          <NativeSelect
            id="centerId"
            name="centerId"
            value={centerId}
            onChange={(e) => {
              setCenterId(e.target.value);
              setPartyUnitId(""); // a party unit is a village of one center
            }}
            {...inv("centerId")}
          >
            <option value="">{options.allowNoCenter ? `— ${NO_CENTER_LABEL} (بدون مركز) —` : "اختر المركز"}</option>
            {options.centers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField
          id="partyUnitId"
          label="الوحدة الحزبية"
          error={err("partyUnitId")}
          hint={!centerId ? "اختر المركز أولًا" : units.length === 0 ? "لا توجد قرى / وحدات مسجلة لهذا المركز" : undefined}
        >
          <NativeSelect id="partyUnitId" name="partyUnitId" value={partyUnitId} onChange={(e) => setPartyUnitId(e.target.value)} disabled={!centerId} {...inv("partyUnitId")}>
            <option value="">— بدون وحدة —</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {centerChanged && (
          <FormField id="moveReason" label="سبب النقل إلى مركز آخر" required error={err("moveReason")} className="sm:col-span-2" hint="يُحفظ في سجل النقل بين المراكز.">
            <Textarea id="moveReason" name="moveReason" maxLength={300} rows={2} {...inv("moveReason")} />
          </FormField>
        )}
        {!centerChanged && unitChanged && (
          <FormField id="moveReason" label="سبب تغيير الوحدة الحزبية (اختياري)" error={err("moveReason")} className="sm:col-span-2">
            <Input id="moveReason" name="moveReason" maxLength={300} />
          </FormField>
        )}
        <FormField id="partyCode" label="كود الحزب" error={err("partyCode")} hint={`اختياري. ${PARTY_CODE_HINT}`}>
          <Input
            id="partyCode"
            name="partyCode"
            dir="ltr"
            inputMode="numeric"
            maxLength={20}
            placeholder={PARTY_CODE_EXAMPLE}
            defaultValue={values.partyCode}
            className="text-left font-mono"
            {...inv("partyCode")}
          />
        </FormField>
        <FormField id="joinDate" label="تاريخ الانضمام للحزب" required error={err("joinDate")}>
          {dateInput("joinDate", today)}
        </FormField>
        <FormField id="positionId" label="المنصب الحزبي" required error={err("positionId")}>
          <NativeSelect id="positionId" name="positionId" defaultValue={values.positionId ?? ""} {...inv("positionId")}>
            <option value="">اختر المنصب</option>
            {options.positions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="committeeId" label={SECRETARIAT_LABEL} error={err("committeeId")}>
          <NativeSelect id="committeeId" name="committeeId" value={committeeId} onChange={(e) => setCommitteeId(e.target.value)} {...inv("committeeId")}>
            <option value="">— لا يوجد —</option>
            {options.committees.map((c) => (
              <option key={c.id} value={c.id}>
                {secretariatBothNames(c)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField
          id="committeeLevel"
          label="مستوى الأمانة"
          required={!!committeeId}
          error={err("committeeLevel")}
          hint={committeeId ? "المحافظة أو أي مركز، حتى لو لم يكن مركز العضو." : undefined}
        >
          <NativeSelect
            id="committeeLevel"
            name="committeeLevel"
            value={committeeId ? committeeLevel : ""}
            onChange={(e) => setCommitteeLevel(e.target.value)}
            disabled={!committeeId}
            {...inv("committeeLevel")}
          >
            <option value="">{committeeId ? "اختر المستوى" : "اختر الأمانة أولًا"}</option>
            <option value={SECRETARIAT_GOVERNORATE}>{committee ? secretariatLabel(committee, null) : SECRETARIAT_GOVERNORATE_LABEL}</option>
            {options.committeeCenters.map((c) => (
              <option key={c.id} value={c.id}>
                {committee ? secretariatLabel(committee, c.name) : c.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="committeeRoleId" label="الدور في الأمانة" required={!!committeeId} error={err("committeeRoleId")}>
          <NativeSelect
            id="committeeRoleId"
            name="committeeRoleId"
            value={committeeId ? committeeRoleId : ""}
            onChange={(e) => setCommitteeRoleId(e.target.value)}
            disabled={!committeeId}
            {...inv("committeeRoleId")}
          >
            <option value="">{committeeId ? "اختر الدور" : "اختر الأمانة أولًا"}</option>
            {options.committeeRoles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="notes" label="ملاحظات" error={err("notes")} hint="حتى ٥٠٠ حرف. لا تظهر لمستخدمي القراءة فقط." className="sm:col-span-2">
          <Textarea id="notes" name="notes" maxLength={500} rows={3} defaultValue={values.notes} {...inv("notes")} />
        </FormField>
      </Section>

      {/* 4. Education */}
      <Section n={4} title="التعليم">
        <FormField id="occupationStatus" label="الحالة المهنية" required error={err("occupationStatus")}>
          <NativeSelect
            id="occupationStatus"
            name="occupationStatus"
            value={occupation}
            onChange={(e) => setOccupation(e.target.value as OccupationStatus)}
            {...inv("occupationStatus")}
          >
            <option value="">اختر</option>
            {OCCUPATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {OCCUPATION_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="educationLevel" label="المؤهل الدراسي" error={err("educationLevel")}>
          <NativeSelect id="educationLevel" name="educationLevel" defaultValue={values.educationLevel ?? ""} {...inv("educationLevel")}>
            <option value="">— غير محدد —</option>
            {EDUCATION_LEVELS.map((l) => (
              <option key={l} value={l}>
                {EDUCATION_LABELS[l]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {showField("university") && (
          <FormField id="university" label="الجامعة" error={err("university")}>
            {textInput("university", 120)}
          </FormField>
        )}
        {showField("faculty") && (
          <FormField id="faculty" label="الكلية" error={err("faculty")}>
            {textInput("faculty", 120)}
          </FormField>
        )}
        {showField("academicYear") && (
          <FormField id="academicYear" label="الفرقة الدراسية" required error={err("academicYear")}>
            <NativeSelect id="academicYear" name="academicYear" defaultValue={values.academicYear ?? ""} {...inv("academicYear")}>
              <option value="">اختر</option>
              {[1, 2, 3, 4, 5, 6, 7].map((y) => (
                <option key={y} value={y}>
                  الفرقة {formatNumber(y)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        )}
        {showField("graduationYear") && (
          <FormField id="graduationYear" label="سنة التخرج" error={err("graduationYear")}>
            {ltrInput("graduationYear", 4, "numeric")}
          </FormField>
        )}
        {showField("qualification") && (
          <FormField id="qualification" label="المؤهل" error={err("qualification")}>
            {textInput("qualification", 120)}
          </FormField>
        )}
        <FormField id="higherDegrees" label="الدرجات العلمية الأعلى" error={err("higherDegrees")} hint="مثل: ماجستير، دكتوراه، دبلومات. حتى ٥٠٠ حرف." className="sm:col-span-2">
          <Textarea id="higherDegrees" name="higherDegrees" maxLength={500} rows={2} defaultValue={values.higherDegrees} {...inv("higherDegrees")} />
        </FormField>
      </Section>

      {/* 5. Marital status + military service */}
      <Section n={5} title="الحالة الاجتماعية والخدمة العسكرية">
        <FormField id="maritalStatus" label="الحالة الاجتماعية" error={err("maritalStatus")}>
          <NativeSelect id="maritalStatus" name="maritalStatus" defaultValue={values.maritalStatus ?? ""} {...inv("maritalStatus")}>
            <option value="">— غير محدد —</option>
            {MARITAL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {MARITAL_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {gender === "MALE" ? (
          <FormField id="militaryStatus" label="الخدمة العسكرية" error={err("militaryStatus")}>
            <NativeSelect id="militaryStatus" name="militaryStatus" defaultValue={values.militaryStatus ?? ""} {...inv("militaryStatus")}>
              <option value="">— غير محدد —</option>
              {MILITARY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {MILITARY_LABELS[s]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        ) : (
          <div className="space-y-1.5">
            <p className="text-sm font-medium">الخدمة العسكرية</p>
            <p className="text-xs text-muted-foreground">{gender === "FEMALE" ? "لا تنطبق (أنثى)." : "تظهر للذكور بعد إدخال الرقم القومي."}</p>
            {err("militaryStatus") && <p className="text-xs text-destructive">{err("militaryStatus")}</p>}
          </div>
        )}
      </Section>

      {/* 6. Work */}
      <Section n={6} title="بيانات العمل">
        {showField("jobTitle") ? (
          <>
            <FormField id="jobTitle" label="الوظيفة" required error={err("jobTitle")}>
              {textInput("jobTitle", 120)}
            </FormField>
            <FormField id="employer" label="جهة العمل" error={err("employer")}>
              {textInput("employer", 120)}
            </FormField>
            <FormField id="employerAddress" label="عنوان جهة العمل" error={err("employerAddress")} className="sm:col-span-2">
              {textInput("employerAddress", 200)}
            </FormField>
          </>
        ) : (
          <p className="text-sm text-muted-foreground sm:col-span-2">
            {occupation ? `لا تنطبق على الحالة المهنية «${OCCUPATION_LABELS[occupation]}».` : "اختر الحالة المهنية في قسم التعليم أولًا."}
          </p>
        )}
      </Section>

      {/* 7. Political background */}
      <Section n={7} title="الخبرات السياسية">
        <YesNo name="hasPreviousParty" label="هل سبق لك عضوية حزب سياسي آخر؟" value={prevParty} onChange={setPrevParty} />
        {prevParty && (
          <>
            <FormField id="prevPartyName" label="اسم الحزب" required error={err("prevPartyName")}>
              {textInput("prevPartyName", 120)}
            </FormField>
            <FormField id="prevPartyPosition" label="الموقع التنظيمي" error={err("prevPartyPosition")}>
              {textInput("prevPartyPosition", 120)}
            </FormField>
            <FormField id="prevPartyJoinDate" label="تاريخ الانضمام" error={err("prevPartyJoinDate")}>
              {dateInput("prevPartyJoinDate", today)}
            </FormField>
            <FormField id="prevPartyEndDate" label="تاريخ انتهاء العضوية" error={err("prevPartyEndDate")}>
              {dateInput("prevPartyEndDate", today)}
            </FormField>
          </>
        )}
        <div className="border-t sm:col-span-2" />
        <YesNo name="wasParliamentMember" label="هل سبق لك (أو حاليًا) عضوية البرلمان؟" value={parliament} onChange={setParliament} />
        {parliament && (
          <>
            <FormField id="parliamentDistrict" label="الدائرة الانتخابية" required error={err("parliamentDistrict")}>
              {textInput("parliamentDistrict", 120)}
            </FormField>
            <FormField id="parliamentTerm" label="الفصل التشريعي" error={err("parliamentTerm")}>
              {textInput("parliamentTerm", 60)}
            </FormField>
          </>
        )}
      </Section>

      {/* 8. Syndicates */}
      <Section n={8} title="عضوية النقابات" note="سطر لكل نقابة أو جهة. أرقام العضوية لا تُحفظ قيمها في سجل التعديلات.">
        <div className="space-y-3 sm:col-span-2">
          {syndicates.length === 0 && <p className="text-sm text-muted-foreground">لا توجد عضويات نقابية مسجلة.</p>}
          {syndicates.map((row, i) => (
            <div key={row.key} className="grid items-end gap-2 sm:grid-cols-[1fr_12rem_auto]" data-syndicate-row>
              <div className="space-y-1.5">
                <label htmlFor={`syndicateName-${row.key}`} className="text-sm font-medium">
                  اسم الجهة / النقابة ({formatNumber(i + 1)})
                </label>
                <Input id={`syndicateName-${row.key}`} name="syndicateName" maxLength={120} defaultValue={row.institutionName} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`syndicateNumber-${row.key}`} className="text-sm font-medium">
                  رقم العضوية
                </label>
                <Input id={`syndicateNumber-${row.key}`} name="syndicateNumber" dir="ltr" maxLength={40} defaultValue={row.membershipNumber ?? ""} className="text-left" />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`حذف النقابة ${formatNumber(i + 1)}`}
                onClick={() => setSyndicates((s) => s.filter((x) => x.key !== row.key))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {errors.syndicates && <p className="text-xs text-destructive">{errors.syndicates}</p>}
          {syndicates.length < MAX_SYNDICATES && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSyndicates((s) => [...s, { key: nextKey.current++, institutionName: "", membershipNumber: null }])}
            >
              <Plus className="h-4 w-4" aria-hidden />
              إضافة نقابة
            </Button>
          )}
        </div>
      </Section>

      {/* 9. Awards */}
      <Section n={9} title="الأوسمة والجوائز">
        <YesNo name="hasAwards" label="هل حصلت على أوسمة أو جوائز؟" value={awards} onChange={setAwards} />
        {awards && (
          <>
            <FormField id="awardBody" label="جهة المنح" required error={err("awardBody")}>
              {textInput("awardBody", 200)}
            </FormField>
            <FormField id="awardDate" label="التاريخ" error={err("awardDate")}>
              {dateInput("awardDate", today)}
            </FormField>
          </>
        )}
      </Section>

      {/* 10. Fee + attachments */}
      <Section n={10} title="رسوم العضوية والمرفقات">
        {canFee ? (
          <>
            <FormField id="feeAmount" label="قيمة الرسوم (جنيه)" error={err("feeAmount")}>
              {ltrInput("feeAmount", 12, "decimal")}
            </FormField>
            <FormField id="feePaidDate" label="تاريخ السداد" error={err("feePaidDate")}>
              {dateInput("feePaidDate", today)}
            </FormField>
            <FormField id="feeReceiptNumber" label="رقم الإيصال" error={err("feeReceiptNumber")}>
              {ltrInput("feeReceiptNumber", 40)}
            </FormField>
          </>
        ) : (
          <p className="text-sm text-muted-foreground sm:col-span-2">بيانات سداد الرسوم يسجلها مسؤول التنظيم أو مدير النظام.</p>
        )}
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="mb-1.5 text-sm font-medium">المرفقات المستلمة ورقيًا</legend>
          {ATTACHMENT_FIELDS.map((f) => (
            <label key={f} className="flex items-center gap-2 text-sm">
              {f === "attIdCopy" ? (
                // Both card sides uploaded → ticked automatically (the server sets it too).
                <Checkbox name={f} checked={bothCardSides || idCopy} disabled={bothCardSides} onCheckedChange={(v) => setIdCopy(v === true)} />
              ) : (
                <Checkbox name={f} defaultChecked={values[f] === "on"} />
              )}
              {ATTACHMENT_LABELS[f]}
              {f === "attIdCopy" && bothCardSides && <span className="text-xs text-muted-foreground">(تلقائيًا: وجها البطاقة مرفوعان)</span>}
            </label>
          ))}
          <p className="text-xs text-muted-foreground">باستثناء صورة البطاقة (قسم ٢) لا تُرفع صور المستندات إلى النظام؛ تُحفظ الأصول الورقية في الملف.</p>
        </fieldset>
      </Section>

      {/* 11. Declaration (= consent) */}
      <Section n={11} title="الإقرار">
        <div className="space-y-2 sm:col-span-2">
          <p className="text-sm">
            <span className="font-medium">إقرار العضو (موافقته على تسجيل بياناته)</span>
            {mode === "create" ? (
              <span className="ms-0.5 text-primary" aria-hidden>
                *
              </span>
            ) : !hasConsent ? (
              <span className="ms-2 rounded-md bg-brand-gold-soft px-2 py-0.5 text-xs font-semibold text-brand-gold-text">الموافقة غير مسجلة</span>
            ) : null}
          </p>
          <p className="text-xs text-muted-foreground">
            «{CONSENT_METHOD_LABELS.PAPER_FORM}» تعني أن العضو وقّع الإقرار على الاستمارة الورقية الرسمية.
            {mode === "edit" && hasConsent && " بعد تسجيل الإقرار لا يمكن حذفه، ويمكن تصحيح تاريخه أو طريقته فقط."}
          </p>
        </div>
        <FormField id="consentDate" label="تاريخ الإقرار" required={mode === "create" || hasConsent} error={err("consentDate")}>
          {dateInput("consentDate", today)}
        </FormField>
        <FormField id="consentMethod" label="طريقة الإقرار" required={mode === "create" || hasConsent} error={err("consentMethod")}>
          <NativeSelect id="consentMethod" name="consentMethod" defaultValue={values.consentMethod ?? ""} {...inv("consentMethod")}>
            <option value="">اختر</option>
            {CONSENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {CONSENT_METHOD_LABELS[m]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </Section>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {mode === "create" ? <UserPlus className="h-4 w-4" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}
          {pending ? "جارٍ الحفظ..." : mode === "create" ? "إضافة العضو" : "حفظ التعديلات"}
        </Button>
        <Button asChild variant="outline">
          <Link href={mode === "edit" ? `/members/${memberId}` : "/members"}>إلغاء</Link>
        </Button>
      </div>
    </form>
  );
}
