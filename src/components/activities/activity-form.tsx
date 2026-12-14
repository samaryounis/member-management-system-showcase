"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { toast } from "sonner";
import { FormField, NativeSelect } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ACTIVITY_TYPE_LABELS, GOVERNORATE_WIDE_LABEL } from "@/lib/member-labels";
import { ACTIVITY_TYPES, MIN_ACTIVITY_DATE, type ActivityInput } from "@/lib/validation/activity";
import { createActivityAction, updateActivityAction } from "@/server/activities/actions";

export interface ActivityFormValues {
  title: string;
  type: string;
  date: string;
  /** "" = not chosen, "none" = governorate-wide */
  center: string;
  place: string;
  description: string;
}

/** Create (no id) or edit an activity (SPEC §8). */
export function ActivityForm({
  id,
  initial,
  centers,
  allowGovernorate,
  maxDate,
}: {
  id?: string;
  initial: ActivityFormValues;
  centers: { id: number; name: string }[];
  allowGovernorate: boolean;
  maxDate: string;
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<{ error: string; link?: { href: string; label: string } } | null>(null);
  const [pending, start] = useTransition();
  const bind = (k: keyof ActivityFormValues) => ({
    id: k,
    name: k,
    value: v[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((old) => ({ ...old, [k]: e.target.value })),
  });

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const input: ActivityInput = {
      title: v.title,
      type: v.type as ActivityInput["type"],
      date: v.date,
      centerId: v.center === "none" ? null : Number(v.center),
      place: v.place,
      description: v.description,
    };
    start(async () => {
      try {
        const r = id ? await updateActivityAction(id, input) : await createActivityAction(input);
        if (!r.ok) return setError(r);
        toast.success(r.message ?? "تم");
        router.push(`/activities/${r.data}`);
      } catch (e) {
        unstable_rethrow(e);
        setError({ error: "تعذر الاتصال بالنظام. ما كتبته ما زال هنا: تأكد من الاتصال ثم اضغط حفظ مرة أخرى." });
      }
    });
  }

  return (
    <Card className="max-w-3xl shadow-card">
      <CardContent className="pt-6">
        <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
          <FormField id="title" label="عنوان الفعالية" required className="sm:col-span-2">
            <Input {...bind("title")} required minLength={3} maxLength={200} autoFocus={!id} />
          </FormField>
          <FormField id="type" label="النوع" required>
            <NativeSelect {...bind("type")} required>
              <option value="">اختر النوع</option>
              {ACTIVITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACTIVITY_TYPE_LABELS[t]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="date" label="التاريخ" required>
            <Input {...bind("date")} type="date" required min={MIN_ACTIVITY_DATE} max={maxDate} />
          </FormField>
          <FormField id="center" label="المركز" required>
            <NativeSelect {...bind("center")} required>
              <option value="">اختر المركز</option>
              {allowGovernorate && <option value="none">{GOVERNORATE_WIDE_LABEL} (كل المراكز)</option>}
              {centers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="place" label="المكان">
            <Input {...bind("place")} maxLength={200} />
          </FormField>
          <FormField id="description" label="الوصف" className="sm:col-span-2">
            <Textarea {...bind("description")} maxLength={2000} rows={5} />
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error.error}{" "}
              {error.link && (
                <Link href={error.link.href} target="_blank" className="font-semibold underline underline-offset-4">
                  {error.link.label}
                </Link>
              )}
            </p>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "جارٍ الحفظ..." : id ? "حفظ التعديلات" : "إضافة الفعالية"}
            </Button>
            <Button asChild variant="outline">
              <Link href={id ? `/activities/${id}` : "/activities"}>إلغاء</Link>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
