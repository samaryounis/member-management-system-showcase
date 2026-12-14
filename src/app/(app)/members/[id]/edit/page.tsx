import type { Metadata } from "next";
import { MemberForm } from "@/components/members/member-form";
import { PhotoManager } from "@/components/members/member-actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { hasPermission } from "@/lib/permissions";
import { requirePermission } from "@/server/auth";
import { withRecordAccess } from "@/server/page-access";
import { getMemberFormValues, memberFormOptions } from "@/server/members/queries";

export const metadata: Metadata = { title: "تعديل عضو" };

export default async function EditMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("member.write");
  const { id } = await params;
  const [current, options] = await Promise.all([withRecordAccess(getMemberFormValues(user, id)), memberFormOptions(user)]);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">تعديل بيانات عضو</p>
        <h1 className="text-2xl font-bold text-primary [overflow-wrap:anywhere]">{current.fullName}</h1>
      </div>
      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-base">الصورة الشخصية</CardTitle>
        </CardHeader>
        <CardContent>
          <PhotoManager memberId={id} name={current.fullName} hasPhoto={current.hasPhoto} />
        </CardContent>
      </Card>
      <MemberForm
        mode="edit"
        memberId={id}
        values={current.values}
        options={options}
        maskedNationalId={current.maskedNationalId}
        hasConsent={current.hasConsent}
        originalCenterId={current.originalCenterId}
        currentGender={current.gender}
        syndicates={current.syndicates}
        idCardImages={current.idCardImages}
        version={current.version}
        canFee={hasPermission(user, "member.viewFee")}
      />
    </div>
  );
}
