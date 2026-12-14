import type { Metadata } from "next";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatNumber } from "@/lib/format";
import { isLocked } from "@/lib/lockout";
import { ROLE_LABELS } from "@/lib/permissions";
import { requirePermission } from "@/server/auth";
import { listUsers } from "@/server/users/service";

export const metadata: Metadata = { title: "المستخدمون" };

const ROLE_BADGE: Record<string, string> = {
  SUPER_ADMIN: "bg-primary-soft text-primary",
  ORG_ADMIN: "bg-brand-gold-soft text-brand-gold-text",
  DATA_ENTRY: "bg-brand-green-soft text-brand-green",
  READ_ONLY: "bg-brand-gray-soft text-brand-gray-text",
};

export default async function UsersPage() {
  const me = await requirePermission("users.manage");
  const users = await listUsers();
  const now = new Date();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary">المستخدمون</h1>
          <p className="text-sm text-muted-foreground">{formatNumber(users.length)} مستخدم</p>
        </div>
        <Button asChild>
          <Link href="/users/new">
            <UserPlus className="h-4 w-4" aria-hidden />
            مستخدم جديد
          </Link>
        </Button>
      </div>

      <Card className="shadow-card">
        <CardContent className="p-0">
          <Table className="min-w-[820px]">
              <TableHeader>
                <TableRow>
                  <TableHead>الاسم</TableHead>
                  <TableHead>اسم المستخدم</TableHead>
                  <TableHead>الصلاحية</TableHead>
                  <TableHead>النطاق</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead>آخر دخول</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.id} className={u.isActive ? undefined : "opacity-60"}>
                    <TableCell className="whitespace-nowrap font-medium">
                      <Link href={`/users/${u.id}`} className="text-primary hover:underline">
                        {u.fullName}
                      </Link>
                      {u.id === me.id && <span className="ms-2 text-xs text-muted-foreground">(أنت)</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span dir="ltr" className="font-mono text-sm">
                        {u.username}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ROLE_BADGE[u.role]}`}>{ROLE_LABELS[u.role]}</span>
                      {u.role === "ORG_ADMIN" && u.canExport && <span className="ms-1 text-xs text-muted-foreground">+ تصدير</span>}
                    </TableCell>
                    <TableCell className="min-w-40 max-w-56 text-sm">
                      {u.role === "SUPER_ADMIN" || u.allCenters ? (
                        "كل المراكز"
                      ) : u.centerNames.length ? (
                        u.centerNames.join("، ")
                      ) : (
                        <span className="text-brand-gold-text">بدون مراكز</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1 whitespace-nowrap">
                        {u.isActive ? <Badge variant="success">نشط</Badge> : <Badge variant="neutral">غير نشط</Badge>}
                        {isLocked(u.lockedUntil, now) && <Badge variant="destructive">مقفل مؤقتًا</Badge>}
                        {u.mustChangePassword && <Badge variant="warning">كلمة مرور مؤقتة</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatDateTime(u.lastLoginAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
