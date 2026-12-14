"use client";

import { useEffect, useRef, useState } from "react";
import { IdCard, X } from "lucide-react";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ID_CARD_FIELDS, ID_CARD_SIDE_LABELS, type IdCardSide } from "@/lib/member-labels";

const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * One side of the ID card, sent with the member form. The preview shows only the file just picked on this computer;
 * a stored image is never loaded here (Data Entry may replace it but not see it). The server checks everything again.
 */
export function IdCardUpload({ side, stored, error, onPicked }: { side: IdCardSide; stored: boolean; error?: string; onPicked: (picked: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const id = ID_CARD_FIELDS[side];
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  function pick(file: File | undefined) {
    const bad = !!file && (file.size > MAX_BYTES || !ACCEPT.includes(file.type));
    setProblem(bad ? "الصورة يجب أن تكون JPEG أو PNG أو WebP وحجمها حتى ٥ ميجابايت" : null);
    if ((bad || !file) && input.current) input.current.value = "";
    setPreview(file && !bad ? URL.createObjectURL(file) : null);
    onPicked(!!file && !bad);
  }

  return (
    <FormField
      id={id}
      label={`صورة البطاقة — ${ID_CARD_SIDE_LABELS[side]}`}
      error={problem ?? error}
      hint={stored ? "توجد صورة محفوظة. اختر ملفًا فقط لاستبدالها." : "اختياري. JPEG أو PNG أو WebP، حتى ٥ ميجابايت."}
    >
      <div className="space-y-2">
        <div className="flex aspect-[8/5] w-full max-w-64 items-center justify-center overflow-hidden rounded-lg border border-dashed text-muted-foreground">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt={`معاينة ${ID_CARD_SIDE_LABELS[side]} البطاقة`} className="h-full w-full object-contain" />
          ) : (
            <span className="flex flex-col items-center gap-1 text-xs">
              <IdCard className="h-6 w-6" aria-hidden />
              {stored ? "محفوظة ✓" : "لا توجد صورة"}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Input ref={input} id={id} name={id} type="file" accept={ACCEPT.join(",")} className="max-w-64" onChange={(e) => pick(e.target.files?.[0])} />
          {preview && (
            <Button type="button" variant="ghost" size="icon" aria-label={`إلغاء اختيار ${ID_CARD_SIDE_LABELS[side]} البطاقة`} onClick={() => pick(undefined)}>
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </FormField>
  );
}
