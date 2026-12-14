import { isIdCardSide } from "@/lib/member-labels";
import { authorizeApi } from "@/server/auth";
import { viewIdCardImage } from "@/server/members/id-card-service";
import { ForbiddenError, NotFoundError } from "@/server/result";

/**
 * GET /api/id-cards/[memberId]/front|back — the ONLY way a national ID card image leaves the server (SPEC §13):
 * Super Admin / Org Admin + the member in scope. Every view is audited before the image is sent. Never cached.
 */
const HEADERS = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const empty = (status: number) => new Response(null, { status, headers: HEADERS });

export async function GET(_req: Request, { params }: { params: Promise<{ memberId: string; side: string }> }) {
  const auth = await authorizeApi("member.viewIdCardImages");
  if (auth.error) return auth.error;
  const { memberId, side } = await params;
  if (!isIdCardSide(side)) return empty(404);
  try {
    const bytes = await viewIdCardImage(auth.user, memberId, side);
    return new Response(new Uint8Array(bytes), { headers: { ...HEADERS, "Content-Type": "image/webp", "Content-Disposition": "inline" } });
  } catch (e) {
    if (e instanceof NotFoundError) return empty(404);
    if (e instanceof ForbiddenError) return empty(403);
    console.error(`[id-cards] view failed: ${e instanceof Error ? e.name : "error"}`); // wrong key or damaged file
    return empty(500);
  }
}
