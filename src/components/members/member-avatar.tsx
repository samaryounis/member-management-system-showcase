import { cn } from "@/lib/utils";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "");
}

/**
 * Member photo through the authenticated route, or initials when there is none.
 * Plain <img>: photos must never go through a public image optimizer (SPEC §13).
 */
export function MemberAvatar({
  memberId,
  name,
  hasPhoto,
  size = "full",
  className,
  version,
}: {
  memberId: string;
  name: string;
  hasPhoto: boolean;
  size?: "full" | "thumb";
  className?: string;
  /** Changes after an upload so the browser fetches the new image. */
  version?: string | number;
}) {
  if (!hasPhoto) {
    return (
      <div
        aria-label="لا توجد صورة"
        className={cn("flex items-center justify-center rounded-lg bg-primary-soft font-bold text-primary", className)}
      >
        <span className="text-2xl">{initials(name)}</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/photos/${memberId}?size=${size}${version ? `&v=${version}` : ""}`}
      alt={`صورة ${name}`}
      className={cn("rounded-lg border bg-muted object-cover", className)}
    />
  );
}
