/**
 * Loaded with `--import` BEFORE any test module, so src/server/db.ts connects to the test database.
 * (.env itself is loaded by `--env-file=.env`.)
 */
import { tmpdir } from "node:os";
import path from "node:path";
import { testDatabaseUrl } from "./test-db-url";

process.env.MAIN_DATABASE_URL = process.env.DATABASE_URL;
process.env.DATABASE_URL = testDatabaseUrl();
// Test photos go to a throw-away folder, never the real PHOTO_DIR.
process.env.PHOTO_DIR = path.join(tmpdir(), "asyut-members-test-photos");
process.env.ID_CARD_DIR = path.join(tmpdir(), "asyut-members-test-id-cards");
