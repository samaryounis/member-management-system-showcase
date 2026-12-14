/** Report filters in the URL (SPEC §10). Pure; never throws: a broken value is ignored. */
import { toIsoDate } from "../dates";
import { parseMemberFilters, type IdOrNone, type SearchParamsInput } from "./member-filters";

export interface ReportFilters {
  from?: Date;
  to?: Date;
  centerId?: IdOrNone;
}

export function parseReportFilters(sp: SearchParamsInput): ReportFilters {
  const { joinFrom: from, joinTo: to, centerId } = parseMemberFilters(sp); // same URL names: from, to, center
  return { ...(from ? { from } : {}), ...(to ? { to } : {}), ...(centerId !== undefined ? { centerId } : {}) };
}

export function reportFilterKey(f: ReportFilters): string {
  return [f.from ? toIsoDate(f.from) : "", f.to ? toIsoDate(f.to) : "", f.centerId ?? ""].join("|");
}
