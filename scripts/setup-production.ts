/**
 * Prepare an EMPTY production system (IMPLEMENTATION_PLAN Phase 12 A).
 *
 *   npm run setup:production -- <username>
 *
 * Refuses unless: NODE_ENV=production (in .env or the shell), the three keys in .env are set, valid and different, PHOTO_DIR
 * and ID_CARD_DIR are empty, and the database has no users, members, activities or structure yet.
 * Then: runs the migrations (origin lists, secretariat roles), adds the 13 centers, the 45 secretariats and the positions (no
 * villages, no demo users), stores the key check, creates the ONE Super Admin with the username given here and a password
 * typed twice at a hidden prompt (changed at the first login), writes one audit row and prints counts only.
 * Nothing is printed that could be a secret: no password, key or connection string.
 */
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { checkEnvironment, checkPassword, checkUsername, nonEmptyTables, runProductionSetup, SetupError } from "../src/server/setup/production";

/** Read one line without echoing it. Needs a real console: a password never comes from a pipe or a file. */
function readHidden(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) return Promise.reject(new SetupError("Run this in a PowerShell window: the password is typed at a hidden prompt."));
  process.stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();
  let chars: string[] = [];
  return new Promise((resolve, reject) => {
    const finish = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          finish();
          resolve(chars.join(""));
          return;
        }
        if (ch === "\u0003") {
          finish();
          reject(new SetupError("Cancelled. Nothing was changed."));
          return;
        }
        if (ch === "\u007f" || ch === "\b") chars = chars.slice(0, -1);
        else if (ch >= " ") chars.push(ch);
      }
    };
    stdin.on("data", onData);
  });
}

async function askPassword(): Promise<string> {
  console.log("Super Admin password: at least 10 characters with letters and English digits. Nothing shows while you type.");
  for (let attempt = 1; attempt <= 3; attempt++) {
    const first = await readHidden("Password: ");
    const problem = checkPassword(first);
    if (problem) {
      console.log(problem);
      continue;
    }
    if ((await readHidden("Type it again: ")) === first) return first;
    console.log("The two passwords are different.");
  }
  throw new SetupError("No password was set. Nothing was changed.");
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  if (args.length > 1) throw new SetupError("Give only the username: npm run setup:production -- <username>");
  const username = checkUsername(args[0]);
  checkEnvironment();

  const db = new PrismaClient({ log: [], errorFormat: "minimal" });
  try {
    // Before migrating: never change a database that already holds anything.
    const busy = await nonEmptyTables(db);
    if (busy.length) throw new SetupError(`The database is not empty (${busy.join(", ")}). Production setup only runs on a new database.`);
    const password = await askPassword();

    console.log("Running the migrations...");
    try {
      execSync("npx prisma migrate deploy", { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: "1" } });
    } catch {
      throw new SetupError("The migrations failed. Is PostgreSQL running, and is DATABASE_URL right? Nothing else was changed.");
    }

    console.log("Adding the structure and the Super Admin...");
    const counts = await runProductionSetup(db, { username, password });
    console.log("Production setup finished:");
    for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(20)} ${v}`);
    console.log(`  Super Admin: ${username} (must change the password at the first login)`);
    console.log("Next: npm run check:production, then a backup (npm run backup) and npm run restore:test, before any real data.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  // SetupError messages are ours; anything else is shown by name only (a message could hold the connection string).
  console.error(e instanceof SetupError ? `Setup stopped: ${e.message}` : `Setup failed (${e instanceof Error ? e.name : "error"}). No user or structure was saved.`);
  process.exitCode = 1;
});
