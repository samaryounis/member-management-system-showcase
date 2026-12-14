import Image from "next/image";
import { BRAND } from "@/lib/constants";
import { cn } from "@/lib/utils";

/**
 * The full party logo, placed directly on a white or light background (SPEC §3 — no card). It has black parts, so in dark
 * mode it sits on a white badge.
 */
export function BrandLogo({
  height,
  priority = false,
  className,
}: {
  /** Displayed height in CSS pixels; width follows the logo's aspect ratio. */
  height: number;
  priority?: boolean;
  className?: string;
}) {
  const width = Math.round((BRAND.logo.width / BRAND.logo.height) * height);
  return (
    <div className={cn("w-fit dark:rounded-xl dark:bg-white dark:p-2", className)} data-brand-logo>
      <Image src={BRAND.logo.src} alt={BRAND.alt} width={width} height={height} priority={priority} className="block" />
    </div>
  );
}
