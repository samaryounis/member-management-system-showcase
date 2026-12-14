import type { Metadata } from "next";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ROLE_LABELS, scopedCenterIds } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "حسابي" };

export default async function AccountPage() {
  const user = await requireUser();
  const ids = scopedCenterIds(user);
  const centers = ids?.length
    ? await db.center.findMany({ where: { id: { in: ids } }, orderBy: { sortOrder: "asc" }, select: { name: true } })
    : [];

  const rows: [string, React.ReactNode][] = [
    ["الاسم", user.fullName],
    ["اسم المستخدم", <span key="u" dir="ltr">{user.username}</span>],
    ["الصلاحية", ROLE_LABELS[user.role]],
    ["النطاق", ids === null ? "كل المراكز" : centers.length ? centers.map((c) => c.name).join("، ") : "لا توجد مراكز مخصصة"],
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-primary">حسابي</h1>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base">بيانات الحساب</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y text-sm">
              {rows.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 py-3">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-left font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base">تغيير كلمة المرور</CardTitle>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
