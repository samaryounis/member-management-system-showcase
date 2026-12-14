import "server-only";
import { hashNationalId } from "@/lib/crypto";
import { hasPermission, type SessionUser } from "@/lib/permissions";
import { detectQuery } from "@/lib/search";
import { normalizeNationalId } from "@/lib/national-id";
import type { MemberFilters } from "@/lib/validation/member-filters";
import { logAudit } from "../audit";
import { db } from "../db";

/**
 * Searching by national ID (SPEC §7). The masked number and the birth date leave about 100 possible numbers, so without
 * limits the search itself would reveal the full one:
 *  - needs nationalId.search (Read Only doesn't have it);
 *  - every search is audited, without the number;
 *  - users who may not reveal the full number (Data Entry) get MAX_PER_HOUR searches in any 60 minutes.
 * buildMemberWhere calls this, so no list, export or API can forget it.
 */
export const MAX_PER_HOUR = 20;
const HOUR_MS = 3_600_000;
/** The same number again within a minute (Enter after the quick search, refresh, next page) is the same search. */
const SAME_SEARCH_MS = 60_000;

const REFUSED = "البحث بالرقم القومي غير متاح لصلاحيتك";
const LIMITED = `وصلت إلى الحد الأقصى للبحث بالرقم القومي (${MAX_PER_HOUR.toLocaleString("ar-EG")} مرة في الساعة). ابحث بالاسم أو كود الحزب، أو حاول لاحقًا.`;

/** Last search per user. In globalThis because pages and API routes are separate bundles in one process. Never stored. */
const store = globalThis as unknown as { lastNationalIdSearch?: Map<string, { hash: string; at: number; problem: Promise<string | null> }> };
const last = (store.lastNationalIdSearch ??= new Map());

/** The HMACs of the national IDs in these filters (at most two: the free-text box and the national ID box). */
function searchedHashes(f: Pick<MemberFilters, "q" | "nationalId">): string[] {
  const d = f.q ? detectQuery(f.q) : null;
  const typed = [d?.kind === "nationalId" ? d.value : "", normalizeNationalId(f.nationalId ?? "")];
  return typed.filter((v) => /^\d{14}$/.test(v)).map(hashNationalId);
}

/** Why this search may not run (Arabic message for the page), or null. Counts and audits the search. */
export async function nationalIdSearchProblem(user: SessionUser, f: Pick<MemberFilters, "q" | "nationalId">): Promise<string | null> {
  const hashes = searchedHashes(f);
  if (!hashes.length) return null;
  if (!hasPermission(user, "nationalId.search")) return REFUSED;
  const hash = hashes.join();
  const now = Date.now();
  const previous = last.get(user.id);
  if (previous && previous.hash === hash && now - previous.at < SAME_SEARCH_MS) return previous.problem;
  const problem = record(user, hashes.length);
  last.set(user.id, { hash, at: now, problem });
  problem.catch(() => last.delete(user.id));
  return problem;
}

async function record(user: SessionUser, searches: number): Promise<string | null> {
  const entry = { actorId: user.id, entityType: "Member" };
  return db.$transaction(async (tx) => {
    if (!hasPermission(user, "nationalId.reveal")) {
      // One at a time per user: parallel requests can't slip past the limit.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`nid-search:${user.id}`}))`;
      const recent = { actorId: user.id, createdAt: { gt: new Date(Date.now() - HOUR_MS) } };
      const used = await tx.auditLog.count({ where: { ...recent, action: "nationalId.search" } });
      if (used + searches > MAX_PER_HOUR) {
        // Once an hour is enough to see it in the log.
        if (!(await tx.auditLog.count({ where: { ...recent, action: "nationalId.search.limited" } }))) {
          await logAudit({ ...entry, action: "nationalId.search.limited", summary: "تجاوز الحد الأقصى للبحث بالرقم القومي", details: { count: used } }, tx);
        }
        return LIMITED;
      }
    }
    for (let i = 0; i < searches; i++) await logAudit({ ...entry, action: "nationalId.search", summary: "بحث عن عضو بالرقم القومي" }, tx);
    return null;
  });
}
