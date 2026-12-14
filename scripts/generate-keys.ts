/**
 * Generates fresh random keys for national ID and ID card image encryption (SPEC §13).
 *
 *   npm run keys                 → prints new keys to copy into .env
 *   npm run keys -- --write      → writes them into .env ONLY where the value is still empty;
 *                                  never replaces an existing key (that would make stored IDs / images unreadable)
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const KEY_NAMES = ["NATIONAL_ID_KEY", "NATIONAL_ID_HMAC_KEY", "ID_CARD_IMAGE_KEY"] as const;

function newKey(): string {
  return randomBytes(32).toString("base64");
}

function writeIntoEnv(envPath: string): void {
  if (!existsSync(envPath)) {
    console.error(".env not found. Copy .env.example to .env first.");
    process.exit(1);
  }
  let text = readFileSync(envPath, "utf8");
  for (const name of KEY_NAMES) {
    const line = new RegExp(`^${name}=(.*)$`, "m");
    const match = text.match(line);
    const current = match?.[1]?.trim().replace(/^"|"$/g, "") ?? "";
    if (current !== "") {
      console.log(`${name}: already set — left unchanged.`);
      continue;
    }
    const value = `${name}="${newKey()}"`;
    text = match ? text.replace(line, value) : `${text.replace(/\s*$/, "\n")}${value}\n`;
    console.log(`${name}: written to .env`);
  }
  writeFileSync(envPath, text, "utf8");
  console.log("Back these keys up offline, separately from database backups.");
}

if (process.argv.includes("--write")) {
  writeIntoEnv(resolve(process.cwd(), ".env"));
} else {
  console.log("# Paste into .env (only if these keys are not set yet):");
  for (const name of KEY_NAMES) console.log(`${name}="${newKey()}"`);
}
