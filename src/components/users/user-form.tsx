"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Save, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ROLE_LABELS, ROLES, type Role } from "@/lib/permissions";
import { createUserAction, updateUserAction, type UserFormState } from "@/server/users/actions";
import { TempPasswordPanel } from "./temp-password-panel";

export interface UserFormValues {
  id?: string;
  username: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  canExport: boolean;
  allCenters: boolean;
  centerIds: number[];
}

const ROLE_HELP: Record<Role, string> = {
  SUPER_ADMIN: "كل الصلاحيات، بما فيها الإعدادات والمستخدمون وسجل العمليات. يرى كل المراكز.",
  ORG_ADMIN: "إدارة الأعضاء والفعاليات والتقارير، وإضافة أعضاء من ملف، وطلبات التصحيح. التصدير فقط إذا تم تفعيله.",
  DATA_ENTRY: "إضافة وتعديل الأعضاء وتسجيل الحضور في مراكزه فقط.",
  READ_ONLY: "عرض الأعضاء والفعاليات فقط في مراكزه، بدون أرقام الموبايل.",
};

const initial: UserFormState = { status: "idle" };

/** Create (no id) or edit a user. `isSelf`: own account — role and active status are locked (no self-lockout). */
export function UserForm({
  values,
  centers,
  isSelf = false,
}: {
  values: UserFormValues;
  centers: { id: number; name: string }[];
  isSelf?: boolean;
}) {
  const editing = Boolean(values.id);
  const [state, dispatch, pending] = useActionState(editing ? updateUserAction : createUserAction, initial);
  const [role, setRole] = useState<Role>(values.role);
  const [allCenters, setAllCenters] = useState(values.allCenters);
  const [selected, setSelected] = useState<Set<number>>(new Set(values.centerIds));
  const fieldErrors = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  useEffect(() => {
    if (state.status === "saved") {
      toast.success(state.sessionsEnded > 0 ? `تم الحفظ، وتم إنهاء ${state.sessionsEnded} جلسة لتطبيق الصلاحيات الجديدة` : "تم الحفظ");
    }
  }, [state]);

  // Manual dispatch (not <form action>): React would reset the form after every save, which empties the fields after an
  // error and puts the checkboxes back to their OLD values after a successful save (the next save would undo it).
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => dispatch(fd));
  }

  if (state.status === "created") {
    return (
      <Card className="shadow-card">
        <CardContent className="space-y-4 pt-6">
          <TempPasswordPanel password={state.tempPassword} title="تم إنشاء المستخدم. كلمة المرور المؤقتة:" />
          <div className="flex gap-2">
            <Button asChild>
              <Link href={`/users/${state.userId}`}>فتح صفحة المستخدم</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/users">العودة للقائمة</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const isSuper = role === "SUPER_ADMIN";
  const err = (name: string) =>
    fieldErrors[name] ? (
      <p id={`${name}-error`} className="text-xs text-destructive">
        {fieldErrors[name]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      {values.id && <input type="hidden" name="id" value={values.id} />}
      {/* Disabled controls are not submitted: send the locked values explicitly for your own account. */}
      {isSelf && <input type="hidden" name="role" value={values.role} />}
      {isSelf && <input type="hidden" name="isActive" value="on" />}

      {state.status === "error" && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{state.error}</span>
        </div>
      )}

      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-base">بيانات المستخدم</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="fullName">الاسم</Label>
            <Input id="fullName" name="fullName" defaultValue={values.fullName} maxLength={80} required aria-invalid={!!fieldErrors.fullName} />
            {err("fullName")}
          </div>
          <div className="space-y-2">
            <Label htmlFor="username">اسم المستخدم</Label>
            <Input
              id="username"
              name={editing ? undefined : "username"}
              defaultValue={values.username}
              disabled={editing}
              dir="ltr"
              className="text-left"
              maxLength={40}
              autoComplete="off"
              aria-invalid={!!fieldErrors.username}
            />
            {editing ? <p className="text-xs text-muted-foreground">لا يمكن تغيير اسم المستخدم بعد الإنشاء.</p> : err("username")}
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-base">الصلاحية والنطاق</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="role">الصلاحية</Label>
              <Select name={isSelf ? undefined : "role"} value={role} onValueChange={(v) => setRole(v as Role)} disabled={isSelf} dir="rtl">
                <SelectTrigger id="role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{ROLE_HELP[role]}</p>
              {isSelf && <p className="text-xs text-brand-gold-text">لا يمكنك تغيير صلاحيتك أو إيقاف حسابك بنفسك.</p>}
              {err("role")}
            </div>
            <div className="space-y-3 pt-7">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox name={isSelf ? undefined : "isActive"} defaultChecked={values.isActive} disabled={isSelf} />
                الحساب نشط
              </label>
              {role === "ORG_ADMIN" && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox name="canExport" defaultChecked={values.canExport} />
                  مسموح بتصدير ملفات CSV
                </label>
              )}
            </div>
          </div>

          {isSuper ? (
            <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">مدير النظام يرى كل المراكز دائمًا.</p>
          ) : (
            <fieldset className="space-y-3">
              <legend className="mb-2 text-sm font-medium">المراكز المسموح بها</legend>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox name="allCenters" checked={allCenters} onCheckedChange={(c) => setAllCenters(c === true)} />
                كل المراكز
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {centers.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm has-[:disabled]:opacity-50">
                    <Checkbox
                      name="centerIds"
                      value={String(c.id)}
                      disabled={allCenters}
                      checked={allCenters || selected.has(c.id)}
                      onCheckedChange={(checked) =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (checked === true) next.add(c.id);
                          else next.delete(c.id);
                          return next;
                        })
                      }
                    />
                    {c.name}
                  </label>
                ))}
              </div>
              {!allCenters && selected.size === 0 && (
                <p className="text-xs text-brand-gold-text">بدون مراكز لن يرى المستخدم أي أعضاء.</p>
              )}
            </fieldset>
          )}
        </CardContent>
      </Card>

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {editing ? <Save className="h-4 w-4" aria-hidden /> : <UserPlus className="h-4 w-4" aria-hidden />}
          {pending ? "جارٍ الحفظ..." : editing ? "حفظ التعديلات" : "إنشاء المستخدم"}
        </Button>
        <Button asChild variant="outline">
          <Link href="/users">إلغاء</Link>
        </Button>
      </div>
      {editing && <p className="text-xs text-muted-foreground">تغيير الصلاحية أو النطاق أو حالة الحساب يُنهي جلسات المستخدم الحالية.</p>}
    </form>
  );
}
