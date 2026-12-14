import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "تغيير كلمة المرور" };

/** Forced first-login password change (SPEC §11). Users who don't have to change it use /account. */
export default async function ChangePasswordPage() {
  const user = await requireUser({ allowPasswordChange: true });
  if (!user.mustChangePassword) redirect("/account");

  return (
    <Card className="shadow-card">
      <CardHeader>
        <CardTitle className="text-center text-lg">تغيير كلمة المرور</CardTitle>
        <CardDescription className="text-center">
          مرحبًا {user.fullName}، يجب تغيير كلمة المرور قبل استخدام النظام.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChangePasswordForm />
      </CardContent>
    </Card>
  );
}
