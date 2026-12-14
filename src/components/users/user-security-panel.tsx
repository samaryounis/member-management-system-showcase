"use client";

import { useState } from "react";
import { KeyRound, LockOpen, LogOut } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { endUserSessionsAction, resetUserPasswordAction, unlockUserAction } from "@/server/users/actions";
import { TempPasswordPanel } from "./temp-password-panel";

export interface SecurityInfo {
  id: string;
  isSelf: boolean;
  locked: boolean;
  lockedUntilText: string | null;
  lastLoginText: string;
  createdText: string;
  activeSessions: number;
  mustChangePassword: boolean;
}

export function UserSecurityPanel({ info }: { info: SecurityInfo }) {
  const [tempPassword, setTempPassword] = useState<string | null>(null);

  const rows: [string, React.ReactNode][] = [
    ["آخر دخول", info.lastLoginText],
    ["تاريخ الإنشاء", info.createdText],
    ["الجلسات النشطة", info.activeSessions.toLocaleString("ar-EG")],
    [
      "الحالة",
      <span key="s" className="flex flex-wrap justify-end gap-1">
        {info.locked ? <Badge variant="destructive">موقوف مؤقتًا حتى {info.lockedUntilText}</Badge> : <Badge variant="success">غير موقوف</Badge>}
        {info.mustChangePassword && <Badge variant="warning">يجب تغيير كلمة المرور</Badge>}
      </span>,
    ],
  ];

  return (
    <Card className="shadow-card">
      <CardHeader>
        <CardTitle className="text-base">الأمان والجلسات</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="divide-y text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-left">{value}</dd>
            </div>
          ))}
        </dl>

        {tempPassword && <TempPasswordPanel password={tempPassword} title="كلمة المرور المؤقتة الجديدة:" />}

        {info.isSelf ? (
          <p className="text-sm text-muted-foreground">هذا حسابك: لتغيير كلمة المرور استخدم صفحة «حسابي».</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <ConfirmDialog
              trigger={
                <Button variant="outline" size="sm">
                  <KeyRound className="h-4 w-4" aria-hidden />
                  إعادة تعيين كلمة المرور
                </Button>
              }
              title="إعادة تعيين كلمة المرور"
              description="سيتم إنشاء كلمة مرور مؤقتة جديدة، وإلغاء الإيقاف المؤقت، وإنهاء كل جلسات المستخدم. سيُطلب منه تغييرها عند الدخول."
              confirmLabel="إعادة التعيين"
              onConfirm={async () => {
                const r = await resetUserPasswordAction(info.id);
                if (r.ok) setTempPassword(r.data.tempPassword);
                else toast.error(r.error);
              }}
            />
            <ConfirmDialog
              trigger={
                <Button variant="outline" size="sm" disabled={info.activeSessions === 0}>
                  <LogOut className="h-4 w-4" aria-hidden />
                  إنهاء الجلسات
                </Button>
              }
              title="إنهاء كل الجلسات"
              description="سيتم تسجيل خروج المستخدم من كل الأجهزة فورًا."
              confirmLabel="إنهاء الجلسات"
              destructive
              onConfirm={async () => {
                const r = await endUserSessionsAction(info.id);
                if (r.ok) toast.success(`تم إنهاء ${r.data.toLocaleString("ar-EG")} جلسة`);
                else toast.error(r.error);
              }}
            />
            {info.locked && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const r = await unlockUserAction(info.id);
                  if (r.ok) toast.success(r.message ?? "تم");
                  else toast.error(r.error);
                }}
              >
                <LockOpen className="h-4 w-4" aria-hidden />
                إلغاء الإيقاف
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
