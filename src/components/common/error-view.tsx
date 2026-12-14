"use client";

import { RotateCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/** An unexpected error. Never shows the error itself (it could hold data); `digest` finds it in the server log. */
export function ErrorView({ digest }: { digest?: string }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6" data-error-view>
      <div className="max-w-md rounded-lg bg-card p-10 text-center shadow-card">
        <TriangleAlert className="mx-auto h-12 w-12 text-destructive" aria-hidden />
        <h1 className="mt-4 text-xl font-bold">حدث خطأ غير متوقع</h1>
        <p className="mt-2 text-muted-foreground">حاول مرة أخرى. إذا تكرر الخطأ أبلغ مدير النظام.</p>
        {digest && (
          <p className="mt-2 text-xs text-muted-foreground">
            رقم الخطأ: <span dir="ltr" className="font-mono">{digest}</span>
          </p>
        )}
        <div className="mt-6 flex justify-center gap-2">
          <Button onClick={() => window.location.reload()}>
            <RotateCw className="h-4 w-4" aria-hidden />
            حاول مرة أخرى
          </Button>
          <Button asChild variant="outline">
            {/* a full page load on purpose: the app's state may be broken */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/">لوحة التحكم</a>
          </Button>
        </div>
      </div>
    </div>
  );
}
