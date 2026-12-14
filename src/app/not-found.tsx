import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md rounded-lg bg-card p-10 text-center shadow-card">
        <FileQuestion className="mx-auto h-12 w-12 text-muted-foreground" aria-hidden />
        <h1 className="mt-4 text-xl font-bold">الصفحة غير موجودة</h1>
        <p className="mt-2 text-muted-foreground">الرابط غير صحيح أو أن العنصر غير متاح لك.</p>
        <Button asChild className="mt-6">
          <Link href="/">العودة إلى لوحة التحكم</Link>
        </Button>
      </div>
    </main>
  );
}
