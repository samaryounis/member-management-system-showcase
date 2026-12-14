import { MAX_QUERY_LENGTH } from "@/lib/search";
import { isRecordId } from "@/lib/url-values";
import { authorizeApi } from "@/server/auth";
import { nationalIdSearchProblem } from "@/server/members/national-id-search";
import { quickSearch } from "@/server/members/query";

/**
 * GET /api/search/quick?q=[&activity=] — top-bar search (SPEC §7); with an activity id, results say who already attends.
 * Login + member.view; results are scoped by buildMemberWhere.
 * A GET (not a server action) so each keystroke's request can be cancelled. Never cached; the query is not logged.
 */
export async function GET(req: Request) {
  const auth = await authorizeApi("member.view");
  if (auth.error) return auth.error;
  const params = new URL(req.url).searchParams;
  const q = (params.get("q") ?? "").slice(0, MAX_QUERY_LENGTH);
  const activity = params.get("activity");
  const notice = await nationalIdSearchProblem(auth.user, { q });
  const results = notice ? [] : await quickSearch(auth.user, q, isRecordId(activity) ? activity : undefined);
  return Response.json({ results, notice }, { headers: { "Cache-Control": "private, no-store" } });
}
