import "server-only";
import { PrismaClient } from "@prisma/client";

/**
 * One PrismaClient per server process (ARCHITECTURE Q1: lives in src/server so it can never reach the browser).
 * Query logging is OFF on purpose (SPEC §13): logged queries could contain personal data.
 * In development the client is kept on globalThis so hot reload doesn't open a new pool each time.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: [],
    errorFormat: "minimal",
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
