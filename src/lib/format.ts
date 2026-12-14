/**
 * Display formatting in Arabic (SPEC §3: numbers and dates in ar-EG, Cairo time). Pure: client and server.
 */
import { APP_TIME_ZONE } from "./dates";

const numberFmt = new Intl.NumberFormat("ar-EG");
const dateFmt = new Intl.DateTimeFormat("ar-EG", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("ar-EG", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatNumber(n: number): string {
  return numberFmt.format(n);
}

/** A calendar date (stored at 00:00 UTC) — formatted in UTC so the day never shifts. */
export function formatDate(d: Date | null | undefined): string {
  return d ? dateFmt.format(d) : "—";
}

/** A moment in time (createdAt, lastLoginAt...) shown in Cairo time. */
export function formatDateTime(d: Date | null | undefined): string {
  return d ? dateTimeFmt.format(d) : "—";
}

const relativeFmt = new Intl.RelativeTimeFormat("ar-EG", { numeric: "auto" });
/** "قبل ٥ دقائق", "أمس"… up to a month, then the date. */
export function formatTimeAgo(d: Date, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 60_000));
  if (minutes < 1) return "الآن";
  if (minutes < 60) return relativeFmt.format(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relativeFmt.format(-hours, "hour");
  const days = Math.floor(hours / 24);
  return days < 30 ? relativeFmt.format(-days, "day") : formatDate(d);
}
