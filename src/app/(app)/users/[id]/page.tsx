import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UserForm } from "@/components/users/user-form";
import { UserSecurityPanel } from "@/components/users/user-security-panel";
import { formatDateTime } from "@/lib/format";
import { isLocked } from "@/lib/lockout";
import { isRecordId } from "@/lib/url-values";
import { requirePermission } from "@/server/auth";
import { db } from "@/server/db";
import { getUserForEdit } from "@/server/users/service";

export const metadata: Metadata = { title: "تعديل مستخدم" };

export default async function EditUserPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePermission("users.manage");
  const { id } = await params;
  const [user, centers] = await Promise.all([
    isRecordId(id) ? getUserForEdit(id) : null,
    db.center.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true } }),
  ]);
  if (!user) notFound();
  const isSelf = user.id === me.id;
  const locked = isLocked(user.lockedUntil, new Date());

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">المستخدمون</p>
        <h1 className="text-2xl font-bold text-primary">{user.fullName}</h1>
      </div>
      <UserSecurityPanel
        info={{
          id: user.id,
          isSelf,
          locked,
          lockedUntilText: locked ? formatDateTime(user.lockedUntil) : null,
          lastLoginText: formatDateTime(user.lastLoginAt),
          createdText: formatDateTime(user.createdAt),
          activeSessions: user.activeSessions,
          mustChangePassword: user.mustChangePassword,
        }}
      />
      <UserForm
        values={{
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          role: user.role,
          isActive: user.isActive,
          canExport: user.canExport,
          allCenters: user.allCenters,
          centerIds: user.centerIds,
        }}
        centers={centers}
        isSelf={isSelf}
      />
    </div>
  );
}
