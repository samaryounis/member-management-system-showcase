import type { Metadata } from "next";
import { UserForm } from "@/components/users/user-form";
import { requirePermission } from "@/server/auth";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "مستخدم جديد" };

export default async function NewUserPage() {
  await requirePermission("users.manage");
  const centers = await db.center.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true } });

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">المستخدمون</p>
        <h1 className="text-2xl font-bold text-primary">مستخدم جديد</h1>
        <p className="mt-1 text-sm text-muted-foreground">سيتم إنشاء كلمة مرور مؤقتة تظهر مرة واحدة، ويُطلب من المستخدم تغييرها عند أول دخول.</p>
      </div>
      <UserForm
        values={{ username: "", fullName: "", role: "DATA_ENTRY", isActive: true, canExport: false, allCenters: false, centerIds: [] }}
        centers={centers}
      />
    </div>
  );
}
