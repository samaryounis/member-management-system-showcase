import { canExport } from "@/lib/permissions";
import { inGroupFilters } from "@/lib/validation/member-filters";
import { authorizeApi } from "@/server/auth";
import { groupFilters, resolveBrowseGroup } from "@/server/browse/queries";
import { csvResponse } from "@/server/csv-response";
import { exportMembersCsv } from "@/server/export/members-export";

/**
 * GET /api/browse/export?center=<id|none>&unit=<id|none>&<in-group filters> — "تصدير" on a browse group (SPEC §7A).
 * Needs export permission (Super Admin, or Org Admin with canExport) and the group in scope. Audited.
 */
export async function GET(req: Request) {
  const auth = await authorizeApi("member.view");
  if (auth.error) return auth.error;
  if (!canExport(auth.user)) return Response.json({ error: "forbidden" }, { status: 403 });

  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const group = await resolveBrowseGroup(auth.user, sp.center ?? "", sp.unit || undefined);
  if (group === "notFound") return Response.json({ error: "not found" }, { status: 404 });
  if (group === "forbidden") return Response.json({ error: "forbidden" }, { status: 403 });

  const { filters, query } = inGroupFilters(sp);
  const { csv, fileName } = await exportMembersCsv(auth.user, { ...filters, ...groupFilters(group) }, query.sort, "browse");
  return csvResponse(csv, fileName);
}
