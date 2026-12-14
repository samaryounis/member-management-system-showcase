import { importTemplateCsv } from "@/lib/validation/member-import";
import { authorizeApi } from "@/server/auth";
import { csvResponse } from "@/server/csv-response";

/** GET /api/import/template — the empty members file: English and Arabic header rows (SPEC §12). */
export async function GET() {
  const auth = await authorizeApi("import.run");
  if (auth.error) return auth.error;
  return csvResponse(importTemplateCsv(), "members-template.csv");
}
