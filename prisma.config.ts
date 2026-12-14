import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// When this file exists, the Prisma CLI no longer loads .env by itself, so load it here.
// Node's built-in loader: variables already set in the environment are NOT overridden.
if (existsSync(".env")) process.loadEnvFile(".env");

// No usage or version reports to outside servers (SPEC §13).
process.env.CHECKPOINT_DISABLE ??= "1";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // --conditions=react-server lets the seed import modules marked "server-only" (e.g. src/lib/crypto.ts).
    seed: "tsx --conditions=react-server prisma/seed/index.ts",
  },
});
