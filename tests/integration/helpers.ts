/**
 * Shared setup for integration tests. Every test file starts from an EMPTY test database.
 */
import { db } from "../../src/server/db";
import type { Role, SessionUser } from "../../src/lib/permissions";
import { databaseName } from "./test-db-url";

/** Empty every table (guarded: only on a database whose name ends with _test). */
export async function resetDatabase(): Promise<void> {
  const name = databaseName(process.env.DATABASE_URL!);
  if (!name.endsWith("_test")) throw new Error(`refusing to reset ${name}`);
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  }
}

let counter = 0;

/** Create a user row and return it as a SessionUser (as getCurrentUser would). */
export async function makeUser(role: Role, extra: { centerIds?: number[]; allCenters?: boolean; canExport?: boolean } = {}): Promise<SessionUser> {
  counter++;
  const u = await db.user.create({
    data: {
      username: `${role.toLowerCase()}${counter}`,
      fullName: `مستخدم اختبار ${counter}`,
      passwordHash: "x", // never used for login in these tests
      role,
      allCenters: extra.allCenters ?? role === "SUPER_ADMIN",
      canExport: extra.canExport ?? false,
      mustChangePassword: false,
      centers: { create: (extra.centerIds ?? []).map((centerId) => ({ centerId })) },
    },
  });
  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    role,
    canExport: u.canExport,
    allCenters: u.allCenters,
    centerIds: extra.centerIds ?? [],
    mustChangePassword: false,
  };
}

/**
 * resetDatabase() also empties the origin lists the migration inserted; tests create a small set:
 * أسيوط (مركز ديروط, مركز منفلوط) and القاهرة (قسم مصر الجديدة).
 */
export async function makeOrigins() {
  const asyut = await db.originGovernorate.create({ data: { code: "EGY.018", name: "أسيوط", nameNormalized: "اسيوط", sortOrder: 1 } });
  const cairo = await db.originGovernorate.create({ data: { code: "EGY.001", name: "القاهرة", nameNormalized: "القاهره", sortOrder: 2 } });
  const d = (governorateId: number, type: "MARKAZ" | "QISM" | "CITY", name: string, nameNormalized: string) =>
    db.originDistrict.create({ data: { governorateId, type, name, nameNormalized } });
  const dairut = await d(asyut.id, "MARKAZ", "ديروط", "ديروط");
  const manfalut = await d(asyut.id, "MARKAZ", "منفلوط", "منفلوط");
  const heliopolis = await d(cairo.id, "QISM", "مصر الجديدة", "مصر الجديده");
  return { asyut: asyut.id, cairo: cairo.id, dairut: dairut.id, manfalut: manfalut.id, heliopolis: heliopolis.id };
}

export { db };
