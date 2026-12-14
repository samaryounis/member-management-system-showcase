import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "غير مسموح" };

/** Shown when a logged-in user opens a page their role can't use (the check is on the server). */
export default function ForbiddenPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md rounded-lg bg-card p-10 text-center shadow-card" data-page="forbidden">
        <ShieldAlert className="mx-auto h-12 w-12 text-destructive" aria-hidden />
        <h1 className="mt-4 text-xl font-bold">غير مسموح بالوصول</h1>
        <p className="mt-2 text-muted-foreground">ليست لديك صلاحية لفتح هذه الصفحة. إذا كنت تحتاجها، تواصل مع مدير النظام.</p>
        <Button asChild className="mt-6">
          <Link href="/">العودة إلى لوحة التحكم</Link>
        </Button>
      </div>
    </main>
  );
}
