import { parseMemberListQuery } from "@/lib/validation/member-filters";
import { authorizeApi } from "@/server/auth";
import { csvResponse } from "@/server/csv-response";
import { exportMembersCsv, isSensitiveColumn } from "@/server/export/members-export";
import { UserFacingError } from "@/server/result";

/**
 * GET /api/members/export?<search filters>&cols=phone&cols=nationalId — SPEC §12. Super Admin, or Org Admin with canExport;
 * the extra columns are for Super Admin only. Scope comes from the filters builder. Audited.
 */
export async function GET(req: Request) {
  const auth = await authorizeApi("export.run");
  if (auth.error) return auth.error;
  const params = new URL(req.url).searchParams;
  const cols = [...new Set(params.getAll("cols"))];
  if (!cols.every(isSensitiveColumn)) return Response.json({ error: "bad request" }, { status: 400 });
  if (cols.length && auth.user.role !== "SUPER_ADMIN") return Response.json({ error: "forbidden" }, { status: 403 });

  const { filters, sort } = parseMemberListQuery(Object.fromEntries(params), { sort: "name" });
  try {
    const { csv, fileName } = await exportMembersCsv(auth.user, filters, sort, "search", cols);
    return csvResponse(csv, fileName);
  } catch (e) {
    if (e instanceof UserFacingError) return Response.json({ error: e.message }, { status: 422 });
    throw e;
  }
}
