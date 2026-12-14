"use client";

import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Shows a one-time password ONCE. It is not stored anywhere in clear; leaving the page loses it. */
export function TempPasswordPanel({ password, title }: { password: string; title: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="space-y-3 rounded-lg border border-brand-green/40 bg-brand-green-soft p-4">
      <p className="flex items-center gap-2 font-semibold text-brand-green">
        <KeyRound className="h-4 w-4" aria-hidden />
        {title}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <code dir="ltr" className="rounded-md border bg-card px-3 py-2 font-mono text-lg tracking-wider" data-temp-password>
          {password}
        </code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(password);
            setCopied(true);
          }}
        >
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          {copied ? "تم النسخ" : "نسخ"}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        سلّم كلمة المرور المؤقتة للمستخدم بنفسك (لا ترسلها في رسالة جماعية). لن تظهر مرة أخرى، وسيُطلب منه تغييرها عند أول دخول.
      </p>
    </div>
  );
}
