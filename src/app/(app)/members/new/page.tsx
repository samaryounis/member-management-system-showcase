import type { Metadata } from "next";
import { MemberForm } from "@/components/members/member-form";
import { hasPermission } from "@/lib/permissions";
import { requirePermission } from "@/server/auth";
import { memberFormOptions } from "@/server/members/queries";

export const metadata: Metadata = { title: "إضافة عضو" };

export default async function NewMemberPage() {
  const user = await requirePermission("member.write");
  const options = await memberFormOptions(user);
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">الأعضاء</p>
        <h1 className="text-2xl font-bold text-primary">إضافة عضو جديد</h1>
        <p className="mt-1 text-sm text-muted-foreground">الحقول المعلّمة بـ * مطلوبة. الأقسام بنفس ترتيب استمارة العضوية الورقية، وإقرار العضو الموقّع مطلوب قبل التسجيل.</p>
      </div>
      {options.centers.length === 0 ? (
        <p className="rounded-md bg-brand-gold-soft p-4 text-sm text-brand-gold-text">لا توجد مراكز مخصصة لحسابك، لذلك لا يمكنك إضافة أعضاء. تواصل مع مدير النظام.</p>
      ) : (
        <MemberForm mode="create" options={options} canFee={hasPermission(user, "member.viewFee")} />
      )}
    </div>
  );
}
