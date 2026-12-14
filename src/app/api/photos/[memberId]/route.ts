import { isInScope } from "@/lib/permissions";
import { isRecordId } from "@/lib/url-values";
import { authorizeApi } from "@/server/auth";
import { db } from "@/server/db";
import { readPhoto } from "@/server/photos";

/**
 * GET /api/photos/[memberId]?size=thumb|full — the ONLY way a member photo leaves the server (SPEC §13):
 * login + member.view + the member's center in scope. Never cached by the browser or proxies.
 */
export async function GET(req: Request, { params }: { params: Promise<{ memberId: string }> }) {
  const auth = await authorizeApi("member.view");
  if (auth.error) return auth.error;
  const { memberId } = await params;
  const size = new URL(req.url).searchParams.get("size") === "thumb" ? "thumb" : "full";

  const m = isRecordId(memberId)
    ? await db.member.findUnique({ where: { id: memberId }, select: { centerId: true, photoPath: true } })
    : null;
  if (!m) return new Response(null, { status: 404 });
  if (!isInScope(auth.user, m.centerId)) return new Response(null, { status: 403 });
  if (!m.photoPath) return new Response(null, { status: 404 });

  const bytes = await readPhoto(m.photoPath, size);
  if (!bytes) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
