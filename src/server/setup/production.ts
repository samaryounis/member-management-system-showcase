import "server-only";
import { existsSync, readdirSync } from "node:fs";
import type { PrismaClient } from "@prisma/client";
import { CENTERS, PARTY_POSITIONS, SECRETARIATS } from "../../../prisma/data/party-lists";
import { envKeys } from "@/lib/key-check";
import { passwordSchema, usernameSchema } from "@/lib/validation/auth";
import { logAudit } from "../audit";
import { hashPassword } from "../credentials";
import { idCardDir } from "../id-cards";
import { storeKeyChecks } from "../key-check";
import { photoDir } from "../photos";

/**
 * Empty production system (IMPLEMENTATION_PLAN Phase 12 A), used by scripts/setup-production.ts.
 * Adds the real structure (13 centers, 45 secretariats, positions; no villages, no demo users, no members), the key check
 * (Phase 12 B) and ONE Super Admin, in one transaction with one audit row. The origin lists and the secretariat roles come
 * from the migrations. Messages never contain the password or a key.
 */
export class SetupError extends Error {}

/** Never a guessable Super Admin name (owner, 2026-12-12). */
const RESERVED_USERNAMES = new Set(["admin", "administrator", "root", "superadmin", "superuser", "sa", "postgres", "members_app", "test", "user"]);

export function checkUsername(raw: string | undefined): string {
  if (!raw) throw new SetupError("Give the Super Admin username: npm run setup:production -- <username>");
  const parsed = usernameSchema.safeParse(raw);
  if (!parsed.success) throw new SetupError("The username must be 3-40 characters: English letters, digits and . _ - only.");
  if (RESERVED_USERNAMES.has(parsed.data)) throw new SetupError(`"${parsed.data}" is too easy to guess. Choose another username.`);
  return parsed.data;
}

/** Same rule as every password in the app (SPEC §13). Returns the reason in English, never the password. */
export function checkPassword(password: string): string | null {
  const parsed = passwordSchema.safeParse(password);
  if (parsed.success) return null;
  return "The password must be at least 10 characters with letters and English digits (0-9), with no space at either end.";
}

function folderIsEmpty(dir: string): boolean {
  return !existsSync(dir) || readdirSync(dir).length === 0;
}

/** Everything that can be checked without the database. Throws SetupError with the first problem. */
export function checkEnvironment(): void {
  if (process.env.NODE_ENV !== "production") {
    throw new SetupError('NODE_ENV is not "production". This command only prepares a production system (docs/SETUP.md, production setup).');
  }
  try {
    envKeys();
  } catch (e) {
    throw new SetupError(`${e instanceof Error ? e.message : "a key is not valid"}. Make the keys with: npm run keys -- --write`);
  }
  if (!folderIsEmpty(photoDir())) throw new SetupError("PHOTO_DIR is not empty. A new system starts without photos: use a new empty folder.");
  if (!folderIsEmpty(idCardDir())) throw new SetupError("ID_CARD_DIR is not empty. A new system starts without card images: use a new empty folder.");
}

type Db = Pick<PrismaClient, "$queryRaw" | "$transaction">;
type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

type RawDb = Pick<PrismaClient, "$queryRaw">;

/**
 * One fixed query per table (a table name can't be a query parameter): no SQL is ever built from text at run time.
 * Before the first migration the tables don't exist; the caller checks that first.
 */
const TABLE_PROBES = {
  User: (db: RawDb) => db.$queryRaw<unknown[]>`SELECT 1 FROM "User" LIMIT 1`,
  Member: (db: RawDb) => db.$queryRaw<unknown[]>`SELECT 1 FROM "Member" LIMIT 1`,
  Activity: (db: RawDb) => db.$queryRaw<unknown[]>`SELECT 1 FROM "Activity" LIMIT 1`,
  Center: (db: RawDb) => db.$queryRaw<unknown[]>`SELECT 1 FROM "Center" LIMIT 1`,
  Village: (db: RawDb) => db.$queryRaw<unknown[]>`SELECT 1 FROM "Village" LIMIT 1`,
  Committee: (db: RawDb) => db.$queryRaw<unknown[]>`SELECT 1 FROM "Committee" LIMIT 1`,
  PartyPosition: (db: RawDb) => db.$queryRaw<unknown[]>`SELECT 1 FROM "PartyPosition" LIMIT 1`,
  KeyCheck: (db: RawDb) => db.$queryRaw<unknown[]>`SELECT 1 FROM "KeyCheck" LIMIT 1`,
} as const;

/** What already holds data, by table. Empty list = the database may be set up. Tables that don't exist yet count as empty. */
export async function nonEmptyTables(db: RawDb): Promise<string[]> {
  const found: string[] = [];
  for (const [table, probe] of Object.entries(TABLE_PROBES)) {
    const exists = await db.$queryRaw<{ r: string | null }[]>`SELECT to_regclass(${`public."${table}"`})::text AS r`;
    if (exists[0]?.r && (await probe(db)).length) found.push(table);
  }
  return found;
}

export interface SetupCounts {
  centers: number;
  secretariats: number;
  secretariatRoles: number;
  positions: number;
  villages: number;
  originGovernorates: number;
  originDistricts: number;
  users: number;
  members: number;
  keyChecks: number;
}

/** Writes the empty system. The database must be migrated and empty (checked again inside the transaction). */
export async function runProductionSetup(db: Db, input: { username: string; password: string }): Promise<SetupCounts> {
  const username = checkUsername(input.username);
  const problem = checkPassword(input.password);
  if (problem) throw new SetupError(problem);
  envKeys(); // the key check below needs valid keys
  const passwordHash = await hashPassword(input.password);

  return db.$transaction(
    async (tx: Tx) => {
      const busy = await nonEmptyTables(tx);
      if (busy.length) throw new SetupError(`The database is not empty (${busy.join(", ")}). Production setup only runs on a new database.`);
      if ((await tx.committeeRole.count()) === 0 || (await tx.originGovernorate.count()) === 0) {
        throw new SetupError("The migrations did not add the starting lists. Run: npx prisma migrate deploy");
      }

      await tx.center.createMany({ data: CENTERS.map((name, i) => ({ name, sortOrder: i + 1 })) });
      await tx.committee.createMany({
        data: SECRETARIATS.map((s, i) => ({ name: s.name, centerLevelName: s.centerLevelName ?? null, sortOrder: i + 1 })),
      });
      await tx.partyPosition.createMany({ data: PARTY_POSITIONS.map((name, i) => ({ name, sortOrder: i + 1 })) });
      await storeKeyChecks(tx);
      const admin = await tx.user.create({
        data: {
          username,
          fullName: "مدير النظام",
          passwordHash,
          role: "SUPER_ADMIN",
          isActive: true,
          allCenters: true,
          canExport: true,
          mustChangePassword: true, // the password typed at setup is changed at the first login
        },
        select: { id: true },
      });
      const counts: SetupCounts = {
        centers: await tx.center.count(),
        secretariats: await tx.committee.count(),
        secretariatRoles: await tx.committeeRole.count(),
        positions: await tx.partyPosition.count(),
        villages: await tx.village.count(),
        originGovernorates: await tx.originGovernorate.count(),
        originDistricts: await tx.originDistrict.count(),
        users: await tx.user.count(),
        members: await tx.member.count(),
        keyChecks: await tx.keyCheck.count(),
      };
      await logAudit(
        {
          actorId: admin.id,
          action: "system.setup",
          entityType: "System",
          summary: "تهيئة النظام للتشغيل الفعلي: الهيكل ومدير النظام",
          details: { centers: counts.centers, secretariats: counts.secretariats, positions: counts.positions },
        },
        tx,
      );
      return counts;
    },
    { timeout: 60_000 },
  );
}
