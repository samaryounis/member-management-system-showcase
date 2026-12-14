"use client";

import { useActionState } from "react";
import { AlertCircle, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PASSWORD_RULE_TEXT } from "@/lib/validation/auth";
import { changePasswordAction, type FormState } from "@/server/auth-actions";

const initial: FormState = { error: null };

const FIELDS = [
  { name: "currentPassword", label: "كلمة المرور الحالية", autoComplete: "current-password" },
  { name: "newPassword", label: "كلمة المرور الجديدة", autoComplete: "new-password" },
  { name: "confirmPassword", label: "تأكيد كلمة المرور الجديدة", autoComplete: "new-password" },
] as const;

/** Used on /change-password (forced) and /account. Success redirects (all other sessions are ended). */
export function ChangePasswordForm() {
  const [state, formAction, pending] = useActionState(changePasswordAction, initial);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.error && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{state.error}</span>
        </div>
      )}
      {FIELDS.map((f) => {
        const err = state.fieldErrors?.[f.name];
        return (
          <div key={f.name} className="space-y-2">
            <Label htmlFor={f.name}>{f.label}</Label>
            <Input
              id={f.name}
              name={f.name}
              type="password"
              autoComplete={f.autoComplete}
              dir="ltr"
              className="text-left"
              required
              maxLength={200}
              aria-invalid={Boolean(err)}
              aria-describedby={err ? `${f.name}-error` : undefined}
            />
            {err && (
              <p id={`${f.name}-error`} className="text-xs text-destructive">
                {err}
              </p>
            )}
          </div>
        );
      })}
      <p className="text-xs text-muted-foreground">الشروط: {PASSWORD_RULE_TEXT}. سيتم إنهاء جلساتك على الأجهزة الأخرى.</p>
      <Button type="submit" className="w-full" disabled={pending}>
        <KeyRound className="h-4 w-4" aria-hidden />
        {pending ? "جارٍ الحفظ..." : "حفظ كلمة المرور"}
      </Button>
    </form>
  );
}
