# IMPLEMENTATION PLAN — Asyut Membership System

Rules for the agent (Claude Code):

1. Read `SPEC.md` fully first. The spec wins if this plan and the spec disagree.
2. Do one phase at a time. At the end of each phase: run `npm run typecheck`, `npm run lint` and `npm test`,
   fix all errors, then **stop and report** (what was built, how to check it, what's next).
3. Make a git commit at the end of each phase: `phase N: <summary>`.
4. Never overwrite a file without reading it first. Never put real data or secrets in the repo.
5. Windows + PowerShell: commands and npm scripts must work there.
6. Small, reusable files. No giant files. Shared Zod schemas in `src/lib/validation/`.

⏸ = checkpoint: stop and wait for the owner's approval before continuing.

---

## Phase 0 — Environment check (≈ 15 min)

- Check `node -v` (20 or 22), `npm -v`, `git --version`, `psql --version` (PostgreSQL 16).
- Check that PostgreSQL is running and create the database and an app user:
  `members_db`, user `members_app` with a strong password (the owner types the password into `.env` themselves).
- `git init`, create `.gitignore` (node_modules, .next, .env, storage/, backups/).

**Done when:** a `psql` connection to `members_db` works.

## Phase 1 — Architecture proposal ⏸

Write `docs/ARCHITECTURE.md`:
- folder structure (`src/app`, `src/components`, `src/lib`, `src/server`, `prisma`, `storage`, `scripts`, `tests`);
- full Prisma schema draft (all models from SPEC §14);
- route list (pages, server actions, API routes);
- how auth, scope and auditing work;
- national ID encryption design;
- any missing requirements or questions.

**Stop and wait for approval.**

## Phase 2 — Project setup (≈ 1 h)

- `create-next-app` (TypeScript, Tailwind, App Router, `src/`, ESLint) with pinned stable versions.
- Install: prisma@6, @prisma/client@6, zod, bcryptjs, sharp, recharts, lucide-react, clsx, tailwind-merge,
  class-variance-authority, server-only, tsx.
- shadcn/ui init + components: button, input, label, card, badge, table, dialog, select, tabs, dropdown-menu,
  checkbox, textarea, toast/sonner, skeleton, avatar, separator, sheet.
- RTL root layout (`lang="ar" dir="rtl"`), Arabic font, theme colors, security headers in `next.config.ts`.
- `.env.example` with: `DATABASE_URL`, `SESSION_TTL_HOURS`, `NATIONAL_ID_KEY` (32-byte base64),
  `NATIONAL_ID_HMAC_KEY`, `ID_CARD_IMAGE_KEY`, `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`, `SEED_DEMO_PASSWORD`, `PHOTO_DIR`,
  `ID_CARD_DIR`, `BACKUP_DIR`.
- Script `scripts/generate-keys.ts` that prints new random keys for `.env`.

**Done when:** `npm run dev` shows an empty RTL page; typecheck and lint pass.

## Phase 3 — Database (≈ 1.5 h)

- Prisma schema per SPEC §14 with `postgresqlExtensions` + `pg_trgm`, all indexes and constraints.
- `prisma migrate dev --name init`.
- `src/lib/db.ts` Prisma singleton (query logging off).
- Pure helpers + unit tests:
  - `src/lib/arabic.ts` — normalization, search tokens, digit conversion;
  - `src/lib/national-id.ts` — validate, parse (birth date, gender, governorate code);
  - `src/lib/crypto.ts` — AES-256-GCM encrypt/decrypt, HMAC hash, mask;
  - `src/lib/phone.ts` — Egyptian mobile validation.
- Seed `prisma/seed.ts`: centers, villages (3–6 per center, synthetic names), positions, committees,
  Super Admin + one demo user per role, 5,000 synthetic members, ~60 activities, ~25,000 attendance rows.

**Done when:** `npx prisma db seed` finishes, `npm test` passes, Prisma Studio shows the data.

## Phase 4 — Authentication and authorization (≈ 2 h)

- `src/lib/permissions.ts`: roles, permission matrix (SPEC §4), `hasPermission`, `canExport`,
  `memberScopeWhere(user)`, `isInScope(user, centerId)` + unit tests for every role.
- `src/server/auth.ts`: hash/verify, create/destroy session, `getCurrentUser()` (cached per request),
  `requireUser()`, `requirePermission(p)`.
- Login page, logout, lockout after 5 failures, forced password change page, `/account`.
- `middleware.ts`: redirect to `/login` when there is no session cookie (real check stays on the server).
- `src/server/audit.ts`: `logAudit()` helper.
- App shell: white sidebar (items filtered by permission), top bar with quick search box (placeholder for now),
  user menu, mobile drawer, `/forbidden` page.

**Done when:** each demo user can log in and only sees their allowed menu items; wrong password ×5 locks the account. ⏸

## Phase 5 — Settings and users (≈ 2 h)

- One reusable `StructureManager` component used by `/settings/centers`, `/villages`, `/positions`, `/committees`
  (list with counts, add, rename, reorder, delete only when unused). Audited.
- `/users`: list, create, edit (role, active, canExport, allCenters, assigned centers), reset password,
  end sessions. Self-lockout prevention.

**Done when:** Super Admin can manage everything; other roles get `/forbidden` even by typing the URL.

## Phase 6 — Members: add, edit, member file (≈ 4 h)

- Zod `memberSchema` with conditional rules for occupation fields.
- `MemberForm` (client) with sections: personal, party, work/study, notes. Center → village cascade.
  Occupation fields appear/disappear by status. National ID auto-fills birth date / gender preview.
- Photo upload: server action → validate type/size → `sharp` resize to WebP, strip EXIF → save under `PHOTO_DIR`
  with a random name → delete old photo. Route `/api/photos/[memberId]` checks login + scope.
- Create / update actions: permission + scope checks, duplicate rules (SPEC §5.2), encrypt national ID, audit.
- Deactivate / reactivate action with confirmation dialog.
- Member file page `/members/[id]` exactly as SPEC §6, including masked ID + audited reveal.
- Print page `/members/[id]/print` (A4, print CSS).

**Done when:** you can add a member with a photo, find them, open the file, edit, print, deactivate;
duplicates are blocked; a Data Entry user of one center gets `/forbidden` for a member of another center. ⏸

## Phase 7 — Search (≈ 2.5 h)

- `src/server/members/query.ts`: one `buildMemberWhere(filters, user)` used by list, search, reports and export.
- Quick search in the top bar (debounced, auto-detect type, max 8 results, keyboard navigation).
- `/members`: paginated table with basic filters (center, position, status) and sorting.
- `/search`: advanced search with all filters from SPEC §7, URL-based state (shareable / back-button friendly),
  clear-filters button, result count, pagination.
- Tests: Arabic variants, multi-word names, national ID exact match, phone match, pagination totals, scope.

- **Browse by center / village (SPEC §7A):** `/browse` center cards → center members or villages →
  village members; breadcrumb, in-group filters and sorting, printable list, export button (permission-based).
  Reuse the same members table component and `buildMemberWhere` (just add `centerId` / `villageId`).
- Villages CSV import (`center,village`) on `/settings/villages` with preview and confirm.

**Done when:** searching "احمد" finds "أحمد"; queries return in < 300 ms with 5,000 members;
clicking ديروط → القرى → any village shows only that village's members, and the breadcrumb goes back correctly. ⏸

## Phase 8 — Activities and attendance (≈ 3 h)

- `/activities` list with filters; create / edit activity form.
- `/activities/[id]`: details, attendee table (paginated), add attendee (search + role), remove attendee,
  bulk add by pasting party codes (preview → confirm). Scope: only members in the user's centers can be added.
- Member file "الفعاليات والمؤتمرات" section with counts, filters and timeline.
- Audit all changes.

**Done when:** attendance added in an activity appears immediately on each member's file. ⏸

## Phase 9 — Dashboard and reports (≈ 3 h)

- Aggregation functions in `src/server/stats/` (Prisma `groupBy`/`count`, or `Prisma.sql` for monthly buckets),
  all scope-aware.
- Dashboard per SPEC §9 with Recharts components (client) receiving plain data from server components.
- `/reports` per SPEC §10 with date/center filters and print button.

**Done when:** numbers match direct SQL counts; a scoped user's dashboard only counts their centers.

## Phase 10 — CSV import / export (≈ 2.5 h)

- `src/lib/csv.ts` (parse + safe serialize) with tests.
- Import flow per SPEC §12: template download, upload, server validation, preview, confirm/cancel, transaction, audit.
- Export route with permission, scope, optional sensitive columns (Super Admin), BOM, injection protection, audit.

**Done when:** importing a test file with mixed good/bad rows shows correct errors and imports only the good rows. ⏸

## Phase 11 — Hardening, testing and docs (≈ 3 h)

- Go through SPEC §13 line by line and confirm each item (write the result in `docs/SECURITY_CHECKLIST.md`).
- Run all tests from SPEC §15; add missing ones. Check every page on mobile width.
- `scripts/backup.ps1` and `scripts/restore.ps1` (pg_dump custom format + copy of the photos folder
  + copy of the encrypted ID card images folder; the restore test must decrypt at least one card image — SPEC §13A).
- `README.md` (Arabic + English): requirements, setup on Windows, `.env`, migrate, seed, run, demo accounts,
  backup/restore, features list, known limitations.
- `npm run build` must succeed.

**Done when:** a fresh clone can be set up by following only the README. ⏸

## Phase 12 — Production setup (all parts done 2026-12-12; scope agreed with the owner on 2026-12-12)

**Status:** secretariats done (committed). Parts A and B done together (one commit: A needs B's key check). Parts C, D, E, F and G (packages) done: all parts of Phase 12 are done. Next: Phase 13, after the owner's approval.
After Phase 12: Phase 13 (secretariat formation), before any real data is typed in.
Do the parts in this order, one commit each, and stop for the owner after each part.

### Decisions (owner, 2026-12-12)

- **Any PC.** The party hasn't chosen the machine. Everything must work on any Windows PC, from a **separate folder**
  (a clean clone). The owner will first do a **rehearsal on the development PC, with no real data**.
- **Configurable database name.** Nothing may assume `members_db`: the name comes from `DATABASE_URL`, and
  `scripts/db/create-db.sql` takes it as a parameter. Production uses **its own database name**, a **NEW `members_app`
  password** and a **NEW admin password**, all different from development.
- **New keys and backup password** on the production machine (details under "REQUIRED — new secrets" below).
- **No default admin username.** `setup:production` takes the Super Admin username as an argument and asks the password at
  a hidden prompt (typed twice, changed at first login). No name is hard-coded anywhere, and never `admin`.
- **The app starts automatically at Windows logon** (a scheduled task registered by `scripts/install-app-task.ps1`; the
  owner runs it as administrator). It still answers on this PC only (`localhost`).
- **Restore-test database rights (proposal approved).** `create-db.sql` creates the main database AND a pre-made
  `<name>_restore_test`, both owned by `members_app`, and `members_app` gets **no CREATEDB** in production.
  `restore.ps1 -Target` no longer creates or drops a database: it empties `<name>_restore_test`, restores into it and
  empties it again at the end (`-Keep` keeps it), and refuses any other target. Today it runs `DROP/CREATE DATABASE` as the
  app user (`scripts/restore.ps1`, around line 77), which needs CREATEDB. The test-database name in `package.json`
  (`members_restore_test`) must follow the database name. Integration tests (`members_test`) still need CREATEDB, so they
  stay on development PCs only.
- **Package updates (`npm audit`: 6 issues, 5 high) are inside Phase 12, done LAST**, as a separate commit, with all checks.
- `test:backup` may be run in this phase.
- Village names stay empty in production until the owner imports the real list.

### Parts

1. **Secretariats — DONE.** The 45 real secretariats (`prisma/data/party-lists.ts`), each at the governorate and every
   center; per member: level (governorate or ANY center, information only; scope stays on the party center) and a role
   (editable list; starting roles أمين أمانة، أمين مساعد، عضو هيئة مكتب، عضو). Report per secretariat by the member's own
   center. Four position titles that repeated secretariats were removed. See SPEC §5, §10, §11, §12.
2. **A. Empty production system — DONE (with B).** `npm run setup:production -- <username>` (`scripts/setup-production.ts`,
   logic in `src/server/setup/production.ts`); the positions list moved to `prisma/data/party-lists.ts` (`PARTY_POSITIONS`).
   Easy-to-guess usernames (admin, root…) are refused. The password prompt needs a real console. Refuses unless `NODE_ENV=production`, the
   database has no users, members or activities, the photo and card folders are empty, and the three keys are set. Runs
   the migrations (origin lists and secretariat roles come from them), adds the 13 centers, the 45 secretariats and the
   positions list (no villages, no demo users), creates the one Super Admin, writes one audit row, prints counts only.
3. **B. Key check in the database — DONE (with A).** Table `KeyCheck` (migration `20261212120000_key_check`), logic in
   `src/lib/key-check.ts`, start-up check in `src/instrumentation.ts` → `src/server/startup-check.ts`. When PostgreSQL does not
   answer at start, the app starts and checks as soon as it does; until then the keys stay closed (`src/lib/key-gate.ts`).
   No stored check: the app stops in production, warns in development. The dev seed stores it too;
   `scripts/seed-key-check.ts` adds it to an older dev database (only after 20 synthetic members prove the keys). At setup, store an encrypted known value per key (never the key). The
   app refuses to start when `.env` holds other keys; the restore test checks it too, which proves the keys and the backup
   password on an EMPTY system.
4. **C — DONE.** `scripts/check-production.ts` (.env rules in `src/lib/production-check.ts`, unit-tested; programs and tasks via
   `scripts/check-production-system.ps1`; read-only). `scripts/install-app-task.ps1` written (task «Asyut Members - app», at logon,
   `next start -H localhost`, restarted 3× on failure), **never run by Claude**. `create-db.sql` takes `-v db=<name>` (and `-v dev=1`
   for CREATEDB on a development PC; without it members_app loses CREATEDB) and makes `<name>_restore_test`; it needs the superuser,
   so Claude could not run it: **the owner runs it in the rehearsal**. `restore.ps1` empties `<name>_restore_test` instead of
   dropping / creating; `test:backup` makes it on a dev PC when missing. **`npm run check:production`** (prints no secret values): keys present, valid and different; `BACKUP_PASSWORD` ≥ 20;
   no `SEED_*` passwords; `DATABASE_URL` not `CHANGE_ME`, not the development name, not ending in `_test`;
   `TEST_DATABASE_URL` empty; `BACKUP_EXTERNAL_DIR` on another drive than `BACKUP_DIR`; 7-Zip and PostgreSQL found;
   backup task and app task registered; production build present; key check matches; `members_app` without CREATEDB;
   `<name>_restore_test` exists. Includes the restore-test rights change above.
5. **D — DONE.** README §7 «التشغيل الفعلي» / «Production setup» (Arabic first, one command per step, 🛡️ administrator and 🔑 postgres
   password marked, `-v dev=1` marked development only, a box for the rehearsal on the development PC), §8 Before real data, known
   limitations, common problems; `docs/RESTORE_TEST.md`; `docs/SECURITY_CHECKLIST.md`. **D. Documents** (also bring these up to date after C: README's four `create-db.sql` commands now need `-v db=… [-v dev=1]`;
   `docs/RESTORE_TEST.md` still says `-Target members_restore_test`; `docs/SECURITY_CHECKLIST.md` line on test restores; the
   NODE_ENV=production step for setup:production)**:** README section "Production setup / التشغيل الفعلي" (Arabic + English, step by step: clean folder,
   `.env.example`, `npm run keys -- --write`, the owner types `BACKUP_PASSWORD` in Notepad, `setup:production`,
   `check:production`, backup, `restore:test`, the four values on paper, only then real data); fix the `icacls` path in
   README §7 (it says `C:asyut-members`, missing the `\`); update "Known limitations" and `docs/SECURITY_CHECKLIST.md`.
6. **E — DONE.** `npm run test:production` (`tests/e2e/production.ts`, development PC only, own scratch databases): setup refusals,
   the empty system, check:production, the start-up key check on the built app, backup → restore of the empty system (a wrong key of
   each kind fails though nothing is encrypted). `no-unsafe-sql.test.ts` keeps the checklist's SQL line true; the setup query no
   longer uses `$queryRawUnsafe`. README: the project travels as a `git bundle` on the external drive (no remote), also for updates.
   **E. Tests** for A–C, then all checks (typecheck, lint, unit, integration, build, browser suites, print, perf, backup).
7. **F — DONE.** `docs/WINDOWS_CHECKLIST.md` (Arabic first; linked from README §8): BitLocker (Windows Pro; recovery key printed,
   not in a Microsoft account), one Windows account (the same one runs the administrator steps: the tasks belong to it), screen
   lock, `icacls` check, external drive, both tasks checked and a restart test, the paper in the safe, a monthly routine.
   **F. Owner's Windows steps (Claude writes the checklist, never runs them):** BitLocker, Windows account and screen lock,
   `icacls`, external drive, the backup and app tasks, keys on paper.
8. **G. Packages — DONE.** `npm audit`: 0 (was 6). No fixed version exists in Next.js 15 or Prisma 6, and Next.js 16 / Prisma 7 are excluded
   (SPEC §2), so `overrides` in `package.json` replace only the flagged packages: `postcss` inside Next.js → the project's own (8.5.34 →
   8.5.35), `effect` 3.21.0 → 3.22.6 and `deepmerge-ts` 7.1.5 → 8.0.2 inside `@prisma/config` (the command-line tool only). Also
   `@types/node` 22.20.7 → 22.20.8 (stays on 22, the README minimum). The built CSS is byte-identical; all checks pass. Not updated on
   purpose: majors (Next 16, Prisma 7, Tailwind 4, tailwind-merge 3, TypeScript 7, ESLint 10, `@types/node` 26) and minors that fix
   nothing (React 19.3, lucide-react, Playwright). Remove an override once Next.js or Prisma ships the fix (`docs/SECURITY_CHECKLIST.md`,
   risk 3). npm keeps an old nested copy from the lockfile when an override is added: that entry had to be removed first.

- **REQUIRED — new secrets.** The development encryption keys were partly exposed in a chat, so they count as compromised.
  The production database must use a NEW `NATIONAL_ID_KEY`, `NATIONAL_ID_HMAC_KEY`, `ID_CARD_IMAGE_KEY` and `BACKUP_PASSWORD`,
  generated fresh **on the production machine**:
  - start from `.env.example`; never copy the development `.env`, database, images or backups to production;
  - make the keys with `npm run keys -- --write` (never the form that prints them), **before** the first member is saved:
    the keys can't be changed afterwards without re-encrypting the data;
  - the owner types the new `BACKUP_PASSWORD` in Notepad. No key or password is ever pasted into a chat;
  - the owner writes all four on paper for the safe, and a restore test passes with them before any real data.
- The other items of README, "Before real data".

## Phase 13 — Secretariat formation (after Phase 12 is finished; scope agreed with the owner on 2026-12-12) ✅

Spec: SPEC §7B (page) and §12A (import). Owner's decisions, 2026-12-12: الموقع التنظيمي is the slot (secretariat + role), one
sheet row per slot, level from the sheet title; inactive members always shown with a badge; out-of-scope members as a
placeholder row without name (option c); governorate page for Super Admin and `allCenters` users only; import = A (assign to
existing members) + D (prepare the rest as the standard template); print as proposed. No real file: Claude builds a fake sample.
**Correction (owner, 2026-12-12, during part 2): the formation lists the leadership only** (SPEC §7B): أمانة المحافظة / المركز →
its أمين أمانة («أمين المحافظة» / «أمين المركز»), every أمين مساعد, every عضو هيئة مكتب (not عضو); أمانة التنظيم → its أمين أمانة
(«أمين التنظيم»); each of the 43 specialized secretariats → its أمين أمانة only. Everyone else: member file and search. A one-person
slot with two or more shows them all with a warning badge. The sheet import also accepts «عضو هيئة مكتب» rows (SPEC §12A).

**Status:** started 2026-12-12 with the owner's go-ahead; parts 1–4 done (part 2 with the leadership-only correction, part 3
with the owner's slot variants). One commit per part.
**Owner's decision for part 3 (2026-12-12):** the same one-person slot twice in one file = error; a one-person slot already
held at that level = a warning to accept, naming the holder; the import never changes the holder (both show with the badge,
the admin fixes it by hand); أمين مساعد and عضو هيئة مكتب may repeat (SPEC §12A).

1. **Formation page — DONE.** The slots come from `formationPlan` (`src/lib/formation.ts`, pure, unit-tested in
   `tests/unit/formation.test.ts`): the general secretariat, أمانة التنظيم and the roles are found by name after Arabic
   normalization (`FORMATION_NAMES`, checked against `prisma/data/party-lists.ts`); a renamed one is reported on the page.
   `src/server/formation/queries.ts` (`getFormation`): the three short lists, then one query for the members in scope in those
   slots; members outside the scope are only counted (`memberOutOfScopeWhere`, grouped by slot and own center), so their data
   never leaves the database. A one-person slot with two or more: warning badge, and a count under the title. A link to
   `/search?run=1&comlvl=…` for everyone else at that level. Pages `/browse/[centerId]/formation` (`none` → the governorate page) and `/browse/governorate/formation`, «تشكيل
   الأمانة» on every center card and on «أمانة المحافظة», breadcrumb; reveal = the member file's `NationalIdReveal` (one audit
   row per click); Read Only gets no national ID or phone column. `test:e2e:pages` knows both routes.
2. **Print — DONE.** `…/formation/print` for both pages (button «طباعة التشكيل»), `src/components/formation/formation-print.tsx`:
   A4 landscape (an `@page` rule in that page only), logo, title, date and who printed. The general secretariat (several
   slots) is a block kept on one page when it fits, each slot a `<tbody>` never split; the one-slot secretariats share one table
   whose header row repeats on every page, each a `<tbody>` never split. Options (GET): «إخفاء الأمانات الفارغة»
   (`?hideEmpty=1`) and, with nationalId.reveal only, «طباعة الرقم القومي كاملاً» (`?fullId=1`): `getFormation` decrypts the
   members in scope and writes ONE audit row `formation.printFullId` (level and count, never the numbers). Checked: the
   page breaks were measured with Chrome's own engine against the real PDF page counts.
3. **Formation import — DONE.** `/import?mode=formation` («تشكيل أمانة» beside «أعضاء جدد»). Pure reading in
   `src/lib/formation-import.ts`: header row by its six names, level from a title, slot text → the formation's own slots
   (`formationSlotIndex` from `formationPlan`, so the import accepts exactly what the page shows, plus the owner's variants
   «هيئة المكتب», «أمينة»/«مساعدة», «عضوة» via `formationSlotKey`), file-only errors (unknown slot,
   national ID, same person twice, one-person slot twice), and D's CSV. `src/server/import/formation-import.ts`: matching by
   national ID hash, scope, warnings (name / phone differ, another secretariat, a one-person slot already held, the holder named
   only by center when out of scope), token as the members import; confirm sets secretariat, level and role only, in one
   transaction with the change log and ONE audit row `formation.import` (counts). D = `formationUnregisteredAction`: the
   browser saves the CSV. Fake sample `docs/samples/formation-test.csv` (uses the members of `import-test.csv`). Tests:
   `tests/unit/formation-import.test.ts`, `tests/integration/formation-import.test.ts` (including D re-imported after filling
   the required columns). `parseCsvRows` now takes the separator from the first line that has one (a title line may have none).
4. **Tests — DONE.** `tests/integration/formation.test.ts`: leadership only (no plain عضو, no أمين مساعد or عضو هيئة مكتب of
   another secretariat), the warning on a one-person slot with two people (placeholders included), placeholders only for
   leadership slots and no out-of-scope name anywhere in the result, fields per role, governorate page and out-of-scope centers
   refused, full-ID print (only with reveal, in scope only, one audit row without numbers), a renamed list entry reported by the
   page and refused by the import. `npm run test:e2e:formation` (`tests/e2e/formation-ui.ts`, on 36 synthetic members it
   deletes afterwards): the page per role, reveal audited, print of a secretariat longer than a page (no slot split, landscape),
   hide-empty, full-ID print audit, the import with the variants (preview, D, confirm, a held slot given again → both shown
   with the badge), 390px. `test:perf` times the formation (3–4 ms on 5,003 members). SECURITY_CHECKLIST and README updated.

**Done when:** a scoped Data Entry user sees their center's formation with placeholders for other centers' members and no reveal
button; the fake sheet assigns its registered rows and gives the rest as a template. ✅ (2026-12-12)

### After Phase 13: interface changes (owner, 2026-12-13) ✅

1. **«إضافة أعضاء من ملف»** instead of «استيراد الأعضاء» wherever users see it; URL `/import` and code names unchanged; the
   formation mode keeps «استيراد تشكيل الأمانة».
2. **Dark mode:** light / dark / follow the system (default) from the top bar, kept per browser, no flash (inline script with
   the CSP nonce, no package), the party red kept, WCAG AA on every page, the logo on a white badge, print always light
   (SPEC §3). Tests: `test:e2e:theme`; `test:e2e:pages` opens every page in dark at 390px and desktop and measures contrast.

---

## Suggested prompts for each session

Start of the project:
```
Read SPEC.md and IMPLEMENTATION_PLAN.md. Do Phase 0 and Phase 1 only, then stop for my approval.
```

Continuing later (new session):
```
Read SPEC.md and IMPLEMENTATION_PLAN.md, check git log to see which phases are done,
then do the next phase only and stop.
```

If something breaks:
```
<paste the error>. Find the cause, fix it, re-run typecheck/lint/tests, and explain the fix briefly.
```
