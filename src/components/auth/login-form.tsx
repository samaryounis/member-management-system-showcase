"use client";

import { useActionState, useState } from "react";
import { AlertCircle, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LOCK_MINUTES, MAX_FAILED_LOGINS } from "@/lib/lockout";
import { loginAction, type FormState } from "@/server/auth-actions";

const initial: FormState = { error: null };

export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(loginAction, initial);
  const [username, setUsername] = useState(""); // kept after a wrong password (React empties the rest of the form)

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {next && <input type="hidden" name="next" value={next} />}

      {state.error && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{state.error}</span>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="username">اسم المستخدم</Label>
        <Input id="username" name="username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" dir="ltr" className="text-left" required autoFocus maxLength={40} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">كلمة المرور</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" dir="ltr" className="text-left" required maxLength={200} />
      </div>

      <Button type="submit" className="w-full" disabled={pending}>
        <LogIn className="h-4 w-4" aria-hidden />
        {pending ? "جارٍ الدخول..." : "دخول"}
      </Button>

      <p className="text-xs text-muted-foreground">
        بعد {MAX_FAILED_LOGINS.toLocaleString("ar-EG")} محاولات خاطئة متتالية يتم إيقاف الحساب مؤقتًا لمدة{" "}
        {LOCK_MINUTES.toLocaleString("ar-EG")} دقيقة.
      </p>
    </form>
  );
}
