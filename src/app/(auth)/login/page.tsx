import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { safeNextPath } from "@/lib/safe-redirect";
import { firstValue } from "@/lib/url-values";
import { getCurrentUser } from "@/server/auth";

export const metadata: Metadata = { title: "تسجيل الدخول" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = firstValue((await searchParams).next);
  const user = await getCurrentUser();
  if (user) redirect(user.mustChangePassword ? "/change-password" : safeNextPath(next));

  return (
    <Card className="shadow-card">
      <CardHeader>
        <CardTitle className="text-center text-lg">تسجيل الدخول</CardTitle>
      </CardHeader>
      <CardContent>
        <LoginForm next={safeNextPath(next, "")} />
      </CardContent>
    </Card>
  );
}
