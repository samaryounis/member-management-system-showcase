"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, ImagePlus, Trash2, UserCheck, UserX } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  removeMemberPhotoAction,
  revealNationalIdAction,
  setMemberStatusAction,
  uploadMemberPhotoAction,
} from "@/server/members/actions";
import { MemberAvatar } from "./member-avatar";

/** Masked national ID + "إظهار" (audited on the server). The full ID is kept in memory only while shown. */
export function NationalIdReveal({
  memberId,
  masked,
  canReveal,
  className,
}: {
  memberId: string;
  masked: string;
  canReveal: boolean;
  /** e.g. "flex-wrap" in a narrow table column (the formation, SPEC §7B) */
  className?: string;
}) {
  const [full, setFull] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span dir="ltr" className="font-mono" data-national-id>
        {full ?? masked}
      </span>
      {canReveal &&
        (full ? (
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => setFull(null)}>
            <EyeOff className="h-3.5 w-3.5" aria-hidden />
            إخفاء
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await revealNationalIdAction(memberId);
                if (r.ok) setFull(r.data);
                else toast.error(r.error);
              })
            }
          >
            <Eye className="h-3.5 w-3.5" aria-hidden />
            إظهار
          </Button>
        ))}
    </span>
  );
}

/** Deactivate (outlined red + confirm) / reactivate. */
export function MemberStatusButton({ memberId, status }: { memberId: string; status: "ACTIVE" | "INACTIVE" }) {
  const router = useRouter();
  if (status === "ACTIVE") {
    return (
      <ConfirmDialog
        trigger={
          <Button variant="destructive" size="sm">
            <UserX className="h-4 w-4" aria-hidden />
            إيقاف العضوية
          </Button>
        }
        title="إيقاف العضوية"
        description="سيظهر العضو بحالة «غير نشط» في كل القوائم، ويمكن إعادة تفعيله لاحقًا. يُسجل التغيير في سجل التعديلات."
        confirmLabel="إيقاف العضوية"
        destructive
        onConfirm={async () => {
          const r = await setMemberStatusAction(memberId, "INACTIVE");
          if (r.ok) {
            toast.success(r.message ?? "تم");
            router.refresh();
          } else toast.error(r.error);
        }}
      />
    );
  }
  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline" size="sm">
          <UserCheck className="h-4 w-4" aria-hidden />
          تفعيل العضوية
        </Button>
      }
      title="تفعيل العضوية"
      description="سيعود العضو بحالة «نشط»."
      confirmLabel="تفعيل"
      onConfirm={async () => {
        const r = await setMemberStatusAction(memberId, "ACTIVE");
        if (r.ok) {
          toast.success(r.message ?? "تم");
          router.refresh();
        } else toast.error(r.error);
      }}
    />
  );
}

/** Photo on the edit page: upload / replace / remove. */
export function PhotoManager({ memberId, name, hasPhoto }: { memberId: string; name: string; hasPhoto: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [version, setVersion] = useState(0);

  function upload(file: File) {
    if (file.size > 3 * 1024 * 1024) {
      toast.error("حجم الصورة أكبر من ٣ ميجابايت");
      return;
    }
    const fd = new FormData();
    fd.set("photo", file);
    start(async () => {
      const r = await uploadMemberPhotoAction(memberId, fd);
      if (r.ok) {
        toast.success(r.message ?? "تم");
        setVersion((v) => v + 1);
        router.refresh();
      } else toast.error(r.error);
      if (input.current) input.current.value = "";
    });
  }

  return (
    <div className="flex items-center gap-4">
      <MemberAvatar memberId={memberId} name={name} hasPhoto={hasPhoto} className="h-24 w-24" version={version || undefined} />
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label="اختيار صورة"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => input.current?.click()}>
          <ImagePlus className="h-4 w-4" aria-hidden />
          {pending ? "جارٍ الرفع..." : hasPhoto ? "تغيير الصورة" : "إضافة صورة"}
        </Button>
        {hasPhoto && (
          <ConfirmDialog
            trigger={
              <Button type="button" variant="destructive" size="sm" disabled={pending}>
                <Trash2 className="h-4 w-4" aria-hidden />
                حذف الصورة
              </Button>
            }
            title="حذف الصورة"
            description="سيتم حذف صورة العضو نهائيًا من الخادم."
            confirmLabel="حذف"
            destructive
            onConfirm={async () => {
              const r = await removeMemberPhotoAction(memberId);
              if (r.ok) {
                toast.success(r.message ?? "تم");
                router.refresh();
              } else toast.error(r.error);
            }}
          />
        )}
        <p className="w-full text-xs text-muted-foreground">JPEG أو PNG أو WebP، حتى ٣ ميجابايت. تُحذف بيانات الموقع والكاميرا تلقائيًا.</p>
      </div>
    </div>
  );
}

/** "تم الحفظ" toast after redirecting from the form (?saved=created|updated), then cleans the URL. */
export function SavedToast() {
  const params = useSearchParams();
  const router = useRouter();
  const saved = params.get("saved");
  useEffect(() => {
    if (!saved) return;
    toast.success(saved === "created" ? "تمت إضافة العضو" : "تم حفظ التعديلات");
    router.replace(window.location.pathname, { scroll: false });
  }, [saved, router]);
  return null;
}
