/**
 * Date-only helpers. All "date" columns are calendar dates (`@db.Date`), represented in JS as
 * a Date at 00:00 UTC of that day. "Today" is the calendar date in Egypt (Africa/Cairo).
 */

export const APP_TIME_ZONE = "Africa/Cairo";

/** A calendar date as Date at 00:00 UTC, or null if the parts are not a real date (e.g. 31 Feb). */
export function makeDate(year: number, month: number, day: number): Date | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d;
}

/** Today's calendar date in Egypt, as Date at 00:00 UTC. `now` is injectable for tests. */
export function todayInCairo(now: Date = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return makeDate(get("year"), get("month"), get("day"))!;
}

/** Full years between two calendar dates (age on a given day). */
export function yearsBetween(from: Date, to: Date): number {
  let years = to.getUTCFullYear() - from.getUTCFullYear();
  const beforeBirthday =
    to.getUTCMonth() < from.getUTCMonth() ||
    (to.getUTCMonth() === from.getUTCMonth() && to.getUTCDate() < from.getUTCDate());
  if (beforeBirthday) years -= 1;
  return years;
}

/** "YYYY-MM-DD" for a calendar date. */
export function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** A calendar date plus n days. */
export function addDaysUtc(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000);
}

/** Parse "YYYY-MM-DD" (e.g. from a date input or URL) into a calendar date, or null. */
export function parseIsoDate(value: string | null | undefined): Date | null {
  const m = value?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? makeDate(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

/** A date in a person's file: like parseIsoDate, but a year before 1900 is a typing mistake («0202» for 2020) → null. */
export function parsePersonalDate(value: string): Date | null {
  const d = parseIsoDate(value);
  return d && d.getUTCFullYear() >= 1900 ? d : null;
}

/** Cairo's UTC offset in minutes at a given instant (Egypt has used summer time since 2023). */
function cairoOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: APP_TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
  return Math.round((asUtc - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}

/** The instant 00:00 in Cairo on a calendar date (for filtering timestamps by Egyptian day). */
export function startOfCairoDay(day: Date): Date {
  const guess = new Date(day.getTime() - cairoOffsetMinutes(day) * 60_000);
  // Re-check at the guessed instant in case the offset differs there (summer-time switch day).
  return new Date(day.getTime() - cairoOffsetMinutes(guess) * 60_000);
}

/** The same day `n` months earlier; the last day of the month when it doesn't exist (31 March → 28 February). */
export function monthsBefore(d: Date, n: number): Date {
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d.getUTCDate(), lastDay)));
}
