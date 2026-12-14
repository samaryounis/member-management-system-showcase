"use client";

import { useState } from "react";
import Link from "next/link";
import { Search, X } from "lucide-react";
import { NativeSelect } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NO_CENTER_LABEL, OCCUPATION_LABELS, OCCUPATION_STATUSES } from "@/lib/member-labels";
import { MISSING_ITEMS, MISSING_LABELS } from "@/lib/missing-data";
import { SECRETARIAT_GOVERNORATE, SECRETARIAT_GOVERNORATE_LABEL, SECRETARIAT_LABEL, secretariatBothNames } from "@/lib/secretariat";
import { PAGE_SIZES, type MemberSort } from "@/lib/validation/member-filters";
import { SortSelect } from "./sort-select";

export interface SearchFilterOptions {
  centers: { id: number; name: string }[];
  partyUnits: { id: number; name: string; centerId: number }[];
  allowNoCenter: boolean;
  positions: { id: number; name: string }[];
  committees: { id: number; name: string; centerLevelName: string | null }[];
  /** Every center: a secretariat's level may be any of them. */
  committeeCenters: { id: number; name: string }[];
  committeeRoles: { id: number; name: string }[];
  originGovernorates: { id: number; name: string }[];
  originDistricts: { id: number; governorateId: number; label: string }[];
  activities: { id: string; label: string }[];
  canPhone: boolean;
  canNationalId: boolean;
}

/** Current values, as URL strings (the form submits with GET: the URL is the state — SPEC §7). */
export type SearchFilterValues = Partial<Record<string, string>>;

function Field({ id, label, children, className }: { id: string; label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`space-y-1 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

/** Leave empty fields out of the URL (short, readable links); re-enabled right after, for the back button. */
function dropEmpty(e: React.FormEvent<HTMLFormElement>) {
  const empty = [...e.currentTarget.elements].filter(
    (el): el is HTMLInputElement | HTMLSelectElement =>
      (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) && !!el.name && el.value === "" && !el.disabled,
  );
  for (const el of empty) el.disabled = true;
  setTimeout(() => empty.forEach((el) => (el.disabled = false)), 0);
}

/**
 * Advanced search form (/search). Plain GET form: works with the back button and bookmarks. The only client state is
 * the two dependent selects: party unit follows the center, center / qism follows the personal governorate.
 */
export function SearchFilters({
  options,
  values,
  sort,
  defaultSort,
}: {
  options: SearchFilterOptions;
  values: SearchFilterValues;
  sort: MemberSort;
  defaultSort: MemberSort;
}) {
  const [center, setCenter] = useState(values.center ?? "");
  const [unit, setUnit] = useState(values.unit ?? "");
  const [gov, setGov] = useState(values.ogov ?? "");
  const [district, setDistrict] = useState(values.odist ?? "");
  const units = options.partyUnits.filter((u) => String(u.centerId) === center);
  const districts = options.originDistricts.filter((d) => String(d.governorateId) === gov);
  const realCenter = center !== "" && center !== "none";

  const text = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field id={name} label={label}>
      <Input id={name} name={name} defaultValue={values[name] ?? ""} maxLength={100} {...props} />
    </Field>
  );
  const select = (name: string, label: string, all: string, list: { id: number | string; name: string }[]) => (
    <Field id={name} label={label}>
      <NativeSelect id={name} name={name} defaultValue={values[name] ?? ""}>
        <option value="">{all}</option>
        {list.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );

  return (
    <Card className="shadow-card">
      <CardContent className="pt-6">
        <form method="get" action="/search" className="space-y-5" role="search" aria-label="البحث المتقدم" onSubmit={dropEmpty}>
          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="mb-2 text-sm font-semibold text-muted-foreground">بيانات العضو</legend>
            {text("name", "الاسم (أي جزء منه)", { type: "search" })}
            {text("code", "كود الحزب", { dir: "ltr", inputMode: "numeric", className: "text-left font-mono" })}
            {options.canNationalId && text("nid", "الرقم القومي (مطابقة تامة)", { dir: "ltr", inputMode: "numeric", maxLength: 20, className: "text-left font-mono" })}
            {options.canPhone && text("phone", "رقم الموبايل", { dir: "ltr", inputMode: "tel", maxLength: 20, className: "text-left" })}
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="mb-2 text-sm font-semibold text-muted-foreground">البيانات الحزبية</legend>
            <Field id="center" label="المركز">
              <NativeSelect
                id="center"
                name="center"
                value={center}
                onChange={(e) => {
                  setCenter(e.target.value);
                  setUnit("");
                }}
              >
                <option value="">كل المراكز</option>
                {options.allowNoCenter && <option value="none">{NO_CENTER_LABEL} (بدون مركز)</option>}
                {options.centers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="unit" label="الوحدة الحزبية">
              <NativeSelect id="unit" name="unit" value={realCenter ? unit : ""} onChange={(e) => setUnit(e.target.value)} disabled={!realCenter}>
                <option value="">{realCenter ? "كل الوحدات" : "اختر المركز أولًا"}</option>
                {realCenter && <option value="none">— بدون وحدة —</option>}
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {select("pos", "المنصب الحزبي", "كل المناصب", options.positions)}
            {select("com", SECRETARIAT_LABEL, "الكل", options.committees.map((c) => ({ id: c.id, name: secretariatBothNames(c) })))}
            {select("comlvl", "مستوى الأمانة", "كل المستويات", [
              { id: SECRETARIAT_GOVERNORATE, name: SECRETARIAT_GOVERNORATE_LABEL },
              ...options.committeeCenters,
            ])}
            {select("comrole", "الدور في الأمانة", "كل الأدوار", options.committeeRoles)}
            <Field id="status" label="حالة العضوية">
              <NativeSelect id="status" name="status" defaultValue={values.status ?? ""}>
                <option value="">الكل</option>
                <option value="ACTIVE">نشط</option>
                <option value="INACTIVE">غير نشط</option>
              </NativeSelect>
            </Field>
            {text("from", "تاريخ الانضمام من", { type: "date" })}
            {text("to", "تاريخ الانضمام إلى", { type: "date" })}
            <Field id="missing" label="بيانات ناقصة">
              <NativeSelect id="missing" name="missing" defaultValue={values.missing ?? ""}>
                <option value="">— بدون شرط —</option>
                <option value="any">أي بيان ناقص</option>
                {MISSING_ITEMS.map((i) => (
                  <option key={i} value={i}>
                    {MISSING_LABELS[i]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox name="consent" value="missing" defaultChecked={values.consent === "missing"} />
                الموافقة غير مسجلة فقط
              </label>
            </div>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="mb-2 text-sm font-semibold text-muted-foreground">محل الإقامة والعمل</legend>
            <Field id="ogov" label="محافظة الإقامة">
              <NativeSelect
                id="ogov"
                name="ogov"
                value={gov}
                onChange={(e) => {
                  setGov(e.target.value);
                  setDistrict("");
                }}
              >
                <option value="">كل المحافظات</option>
                {options.originGovernorates.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="odist" label="المركز / القسم">
              <NativeSelect id="odist" name="odist" value={gov ? district : ""} onChange={(e) => setDistrict(e.target.value)} disabled={!gov}>
                <option value="">{gov ? "الكل" : "اختر المحافظة أولًا"}</option>
                {districts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
                {gov && <option value="other">أخرى (غير مدرج)</option>}
              </NativeSelect>
            </Field>
            <Field id="occ" label="الحالة المهنية">
              <NativeSelect id="occ" name="occ" defaultValue={values.occ ?? ""}>
                <option value="">الكل</option>
                {OCCUPATION_STATUSES.map((o) => (
                  <option key={o} value={o}>
                    {OCCUPATION_LABELS[o]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="mb-2 text-sm font-semibold text-muted-foreground">الفعاليات</legend>
            <Field id="act" label="حضر الفعالية" className="lg:col-span-2">
              <NativeSelect id="act" name="act" defaultValue={values.act ?? ""}>
                <option value="">— أي فعالية —</option>
                {options.activities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {text("minact", "حد أدنى لعدد الفعاليات", { type: "number", min: 1, max: 1000, inputMode: "numeric" })}
          </fieldset>

          <div className="flex flex-wrap items-end gap-4 border-t pt-4">
            <Field id="sort" label="الترتيب">
              <SortSelect sort={sort} defaultSort={defaultSort} />
            </Field>
            <Field id="size" label="عدد النتائج في الصفحة">
              <NativeSelect id="size" name="size" defaultValue={values.size ?? "25"}>
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n.toLocaleString("ar-EG")}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="ms-auto flex gap-2">
              <Button type="submit" name="run" value="1">
                <Search className="h-4 w-4" aria-hidden />
                بحث
              </Button>
              <Button asChild variant="outline">
                <Link href="/search">
                  <X className="h-4 w-4" aria-hidden />
                  مسح الفلاتر
                </Link>
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
