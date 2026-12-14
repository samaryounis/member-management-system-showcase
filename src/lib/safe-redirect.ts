/**
 * The login page accepts ?next=/some/page to return the user where they were.
 * Only same-site relative paths are allowed (no "//evil.com", no "http:", no backslashes) — open-redirect protection.
 */
export function safeNextPath(next: string | null | undefined, fallback = "/"): string {
  if (!next) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  if (/[\u0000-\u001F\u007F]/.test(next)) return fallback;
  if (next.startsWith("/login") || next.startsWith("/api/")) return fallback;
  return next;
}
