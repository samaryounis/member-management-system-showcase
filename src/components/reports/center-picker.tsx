"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { NativeSelect } from "@/components/common/form-field";

/** Center of the villages section: kept in the URL (?vc=) next to the report filters, without jumping to the top. */
export function CenterPicker({ centers, value }: { centers: { id: number; name: string }[]; value: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  return (
    <NativeSelect
      key={value}
      aria-label="مركز القرى"
      className="h-8 w-36 py-0 print:hidden"
      defaultValue={String(value)}
      disabled={pending}
      onChange={(e) => {
        const next = new URLSearchParams(params);
        next.set("vc", e.target.value);
        start(() => router.replace(`${pathname}?${next}`, { scroll: false }));
      }}
    >
      {centers.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </NativeSelect>
  );
}
