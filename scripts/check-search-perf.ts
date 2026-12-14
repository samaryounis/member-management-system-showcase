/**
 * Phase 7 "done when": search queries answer in < 300 ms with 5,000 members (Phase 9: dashboard and reports too). Runs against the DEV database
 * (read-only: no writes, no audit rows) with the seeded admin (all centers) and entry (ديروط) users.
 *
 *   npm run test:perf
 *
 * Each query runs once to warm up, then 3 times; the slowest of the 3 is compared with the limit. Prints timings only.
 */
import { db } from "../src/server/db";
import { browseTree } from "../src/server/browse/queries";
import { getMemberFile } from "../src/server/members/queries";
import { quickSearch, searchMembers } from "../src/server/members/query";
import { dashboardNumbers, dataCompleteness, latestActivities, recentAudit } from "../src/server/stats/dashboard";
import { getFormation } from "../src/server/formation/queries";
import { buildReport, villageReport } from "../src/server/stats/reports";
import { completenessHistory } from "../src/server/stats/trends";
import { todayInCairo } from "../src/lib/dates";
import type { SessionUser } from "../src/lib/permissions";
import type { MemberFilters, MemberSort } from "../src/lib/validation/member-filters";

const LIMIT_MS = 300;
let failures = 0;

async function sessionUser(username: string): Promise<SessionUser> {
  const u = await db.user.findUniqueOrThrow({ where: { username }, include: { centers: true } });
  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    role: u.role,
    canExport: u.canExport,
    allCenters: u.allCenters,
    centerIds: u.centers.map((c) => c.centerId),
    mustChangePassword: false,
  };
}

async function time(label: string, run: () => Promise<unknown>) {
  await run();
  let worst = 0;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    await run();
    worst = Math.max(worst, performance.now() - t0);
  }
  const ok = worst < LIMIT_MS;
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label.padEnd(58)} ${worst.toFixed(0).padStart(4)} ms`);
}

async function main() {
  // Open every pool connection first: a running server has them, and opening one here would be timed as a slow query.
  await Promise.all(Array.from({ length: 40 }, () => db.$queryRaw`SELECT pg_sleep(0.2)::text`));
  const admin = await sessionUser((process.env.SEED_ADMIN_USERNAME || "admin").toLowerCase());
  const entry = await sessionUser("entry");
  const members = await db.member.count();
  console.log(`members in the database: ${members}`);
  const code = (await db.member.findFirstOrThrow({ where: { partyCode: { not: null } }, select: { partyCode: true } })).partyCode!;
  const activity = await db.activity.findFirst({ select: { id: true } });
  const center = await db.center.findFirstOrThrow({ orderBy: { sortOrder: "asc" }, select: { id: true } });

  const page = (filters: MemberFilters, sort: MemberSort = "name") => searchMembers(admin, { filters, sort, pageSize: 25, page: 1 });
  await time("quick search 'احمد' (admin)", () => quickSearch(admin, "احمد"));
  await time("quick search 'محمد علي' (two words)", () => quickSearch(admin, "محمد علي"));
  await time("quick search party code", () => quickSearch(admin, code));
  await time("quick search code prefix (3 digits)", () => quickSearch(admin, code.slice(0, 3)));
  await time("quick search phone", () => quickSearch(admin, "01012345678"));
  await time("quick search national ID", () => quickSearch(admin, "29001152599133"));
  await time("quick search 'احمد' (entry, scoped)", () => quickSearch(entry, "احمد"));
  await time("relevance: 'محمد', page 1", () => page({ q: "محمد" }, "relevance"));
  await time("relevance: 'محمد', last page", () => searchMembers(admin, { filters: { q: "محمد" }, sort: "relevance", pageSize: 25, page: 10_000 }));
  await time("relevance: one letter 'ا' (nearly everybody)", () => page({ name: "ا" }, "relevance"));
  await time("relevance: 'محمد احمد' + minimum 5 activities", () => page({ name: "محمد احمد", minActivities: 5 }, "relevance"));
  await time("relevance: 'احمد' in one center (browse)", () => page({ name: "احمد", centerId: center.id }, "relevance"));
  await time("members list, newest first, page 1", () => page({}, "newest"));
  await time("members list, last page", () => searchMembers(admin, { filters: {}, sort: "newest", pageSize: 25, page: 10_000 }));
  await time("advanced: name + center + status + occupation", () => page({ name: "احمد", centerId: center.id, status: "ACTIVE", occupationStatus: "EMPLOYED" }));
  await time("advanced: personal governorate (outside Asyut)", () => page({ originGovernorateId: 1 }));
  await time("advanced: join-date range + consent missing", () => page({ joinFrom: new Date(Date.UTC(2020, 0, 1)), consentMissing: true }));
  if (activity) await time("advanced: attended activity", () => page({ activityId: activity.id }));
  await time("advanced: minimum 5 activities", () => page({ minActivities: 5 }));
  await time("advanced: sort by activity count", () => page({}, "activities"));
  await time("browse tree + cards (all counts)", () => browseTree(admin));
  await time("browse: one center, no village", () => page({ centerId: center.id, partyUnitId: "none" }));

  // Phase 13: the formation page (leadership slots; out-of-scope members counted, never read). Nothing is decrypted or audited.
  const entryCenter = await db.center.findUniqueOrThrow({ where: { id: entry.centerIds[0]! }, select: { id: true, name: true } });
  const centerName = (await db.center.findUniqueOrThrow({ where: { id: center.id }, select: { name: true } })).name;
  await time("formation: one center (admin)", () => getFormation(admin, { kind: "center", centerId: center.id, centerName }));
  await time("formation: governorate (admin)", () => getFormation(admin, { kind: "governorate" }));
  await time("formation: own center (entry, placeholders counted)", () =>
    getFormation(entry, { kind: "center", centerId: entryCenter.id, centerName: entryCenter.name }),
  );

  const busiest = await db.member.findFirstOrThrow({ orderBy: { activities: { _count: "desc" } }, select: { id: true } });
  await time("member file (most activities)", () => getMemberFile(admin, busiest.id));

  // Phase 9. The page runs these at the same time; each one is measured as a whole.
  for (const [who, u] of [["admin", admin], ["entry", entry]] as const) {
    await time(`dashboard: cards and charts (${who})`, () => dashboardNumbers(u));
    await time(`dashboard: data completeness (${who})`, () => dataCompleteness(u));
    await time(`dashboard: completeness history (${who})`, () => completenessHistory(u, todayInCairo()));
    await time(`dashboard: activities, operations (${who})`, () => Promise.all([latestActivities(u), recentAudit(u)]));
  }
  await time("missing data: any (search page)", () => page({ missing: "any" }, "newest"));
  await time("report: everything", () => buildReport(admin, {}));
  await time("report: villages", () => villageReport(admin, {}, undefined));
  await time("report: one center and period", () => buildReport(admin, { centerId: center.id, from: new Date(Date.UTC(2024, 0, 1)) }));

  console.log(failures ? `${failures} QUERY/QUERIES TOO SLOW (limit ${LIMIT_MS} ms)` : `ALL QUERIES UNDER ${LIMIT_MS} ms`);
  if (failures) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : "failed");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
