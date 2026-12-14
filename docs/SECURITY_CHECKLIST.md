# Security checklist (SPEC §13)

Reviewed 2026-12-10 (Phase 11), line by line against the code and the tests. Updated 2026-12-12 (Phase 12 A–C: empty production
system, key check, production check, restore-test rights; G: package updates) and for Phase 13 (secretariat formation: page, print,
sheet import). ✅ = done and checked · ⚠️ = the owner must do something.

This is the developer's own review, not an independent security audit.

## Items of SPEC §13

| Item | Result | Where / how it was checked |
|---|---|---|
| Passwords: bcrypt cost 12, min 10 with letters and digits | ✅ | `server/credentials.ts`, `lib/validation/auth.ts`; unit tests |
| Session: 32 random bytes, httpOnly, SameSite=Strict, Secure in production, only SHA-256 stored, 8 hours, deleted at logout | ✅ | `server/auth.ts`; `test:e2e` (cookie flags, old cookie refused after logout) |
| Login: one generic message; 15-minute lock after 5 failures | ✅ | `server/auth-actions.ts`; `test:e2e`. Unknown user names take the same time as known ones |
| National ID: AES-256-GCM, separate HMAC key, last 4 digits | ✅ | `lib/crypto.ts`; unit tests (altered text, wrong key, equal keys refused) |
| Photos outside `public/`, only through a route with login and scope, never cached | ✅ | `api/photos`; `test:e2e` |
| ID card images: own key, random names, name authenticated, never decrypted on disk | ✅ | `lib/file-crypto.ts`, `server/id-cards.ts`; unit and integration tests |
| ID card images: Super / Org Admin in scope only, every view audited first, never in print, export or logs | ✅ | `api/id-cards`; `id-card.test.ts`, `test:print` |
| Replaced or deleted card images overwritten, then removed | ✅ | `shredIdCardImage`; integration tests |
| Authorization on the server for every page, action and API route | ✅ | `test:e2e:pages` opens every route as every role, without login and with a made-up cookie. A new route that the test does not know makes it fail |
| Center scope | ✅ | One filter (`buildMemberWhere`) for lists, search, reports, export; integration tests per role |
| Every input validated; no unsafe SQL | ✅ | Zod / own parsers in every action; no `$queryRawUnsafe` or `$executeRawUnsafe` in `src/`; no `dangerouslySetInnerHTML`. `Prisma.raw` only in `server/members/where-sql.ts`, for column names checked against fixed lists in the code (never input); values are always parameters. **Corrected 2026-12-12:** the Phase 11 review said there was no `Prisma.raw` at all. A unit test (`no-unsafe-sql.test.ts`) keeps all of this true |
| Headers: CSP, frame DENY, nosniff, no-referrer | ✅ | `middleware.ts`, `next.config.ts`; checked on every page by `test:e2e:pages`. Scripts need a nonce (the dark-mode script in `<head>` carries it: `test:e2e:theme` checks the nonce and that nothing is refused); styles allow inline (charts and menus need it) |
| Audit log covers the whole list, never values | ✅ | Every action of the list is written in `src/server`; integration tests look for personal data in the entries |
| No personal data in logs or errors; Prisma logging off | ✅ | All 6 `console.error` calls print an error class or code only |
| No external services | ✅ | `test:e2e:pages`: no browser request leaves the PC. The font is stored in the build. **Fixed in Phase 11:** anonymous Next.js statistics were still on; `npm install` now turns them off |
| `.env` never committed | ✅ | `.gitignore`; not in any commit; `.env.example` has placeholders only |
| Backups | ✅ / ⚠️ | §13A below |
| Synthetic data only | ✅ | Seed IDs have serial 99; the seed refuses a database with members and refuses to run in production |
| Empty production system (Phase 12 A) | ✅ | `setup:production`: production only, empty database and image folders, valid keys, no demo users or villages, one Super Admin whose name is not guessable (`admin` refused) and who must change the password; integration tests |
| Wrong keys can't be used (Phase 12 B) | ✅ | Key check: a known value encrypted per key, never the key. The app stops at start when `.env` holds other keys (and, in production, when no check is stored); until it has checked, no key can be used. Unit tests; tried on the built app with a wrong, an invalid and a missing key |
| Production check (Phase 12 C) | ✅ | `check:production`: read-only, prints no value; the `.env` rules are unit-tested; its output on the development PC was searched for every key and password |
| Secretariat formation (Phase 13) | ✅ | `server/formation/queries.ts`: members outside the viewer's scope are only counted in the database (`groupBy`), never read; their row shows the center only. Same field rules as the member file (Read Only: no ID or phone; «إظهار» audited per click). Governorate page for all-centers users only. Full IDs in print only with `nationalId.reveal`, one audit row with level and count. Tests: `formation.test.ts` (integration, looks for out-of-scope names in the whole result), `test:e2e:formation` |
| Formation sheet import (Phase 13) | ✅ | `server/import/formation-import.ts`: Super / Org Admin; matched by national ID hash; writes only secretariat, level and role, never name or phone; a member outside the scope is an error without a name, a slot holder outside it is named by center only; the preview has no phone or ID; audit with counts only; D sends back only the uploaded file's rows and keeps nothing. Development uses the fake `docs/samples/formation-test.csv` only. Tests: `formation-import.test.ts` (unit, integration), `test:e2e:formation` |
| Dark mode (2026-12-13) | ✅ | No new package and no new CSP source: one inline script with the request's nonce. `localStorage` holds only the word `light` or `dark`, nothing personal. Print is always light, so a printed sheet never depends on the screen setting. Tests: `test:e2e:theme`, `test:e2e:pages` (every page in dark) |
| Not deployed | ✅ | **Added in Phase 11:** the app answers on `localhost` only, not to the office network |
| Legal review and consent | ⚠️ | Owner, before any real data |

## Backups (SPEC §13A)

| Item | Result | Where / how it was checked |
|---|---|---|
| Database, photos and card images in one AES-256 file, file names hidden | ✅ | `npm run test:backup` |
| Password ≥ 20 characters, never on a command line, in the log or in the output | ✅ | 7-Zip reads it from its standard input; test |
| Unencrypted temporary files deleted, also after an error | ✅ | Test. After a power cut, the next run deletes them |
| External copy compared by hash; not connected → local backup, log, dashboard warning | ✅ | Test |
| 30 days; only files with the exact name; only after a good new backup | ✅ | Test |
| Restore test: counts, key check, 5 IDs, card images, missing files; wrong keys fail | ✅ | Test; the test database is emptied at the end (never created or dropped) |
| The live database can't be overwritten | ✅ | A test restore goes only into `<name>_restore_test` (any other target refused); a real restore needs an empty database |
| Daily task registered | ⚠️ | Owner, once: docs/SETUP.md, Production setup step 11 |
| App starts at logon, on localhost only | ⚠️ | Owner, once: docs/SETUP.md step 12. `install-app-task.ps1` was only tried with `-WhatIf`; `check:production` reports both tasks |
| Keys and backup password on paper in a safe | ⚠️ | Owner |

## Known risks, accepted or left to the owner

1. **Disk of the PC.** The database and the photos are not encrypted by the app. BitLocker is needed (docs/SETUP.md, Before real data).
2. **Other Windows accounts** of the PC can read the project folder (`.env`, images) until the `icacls` command of the docs/SETUP.md is run.
3. **Packages: `npm audit` finds 0 since 2026-12-12 (Phase 12 G), thanks to three overrides.** The 6 earlier entries (5 high, 1
   moderate) came from versions pinned by others: `postcss` 8.4.31 inside Next.js 15, and `effect` 3.21.0 and `deepmerge-ts` 7.1.5 inside
   Prisma 6's command-line tool (not in the Prisma client the app runs). The fixed versions come only with Next.js 16 and Prisma 7, which
   SPEC §2 excludes, so `overrides` in `package.json` swap only these three: Next.js uses the project's `postcss` 8.5.35, Prisma's config
   loader uses `effect` 3.22.6 and `deepmerge-ts` 8.0.2 (a major version, but its breaking changes don't touch the one plain merge Prisma
   does). Checked: the built CSS is byte-identical, and all checks pass (Prisma's `generate` and `migrate deploy` run in them). They are in
   `package-lock.json`, so `npm ci` on the party's PC installs exactly these. What remains: Next.js and Prisma were not released with
   these versions, and Prisma 6 has had no release since 2026-04-01. **Run `npm audit` after every package update, and remove an override
   once Next.js or Prisma ships its own fix.**
4. **CREATEDB right.** On the party's PC `members_app` may **not** create databases (`create-db.sql` without `-v dev=1`;
   `check:production` verifies it). The restore test uses a pre-made database. Development PCs keep the right (`-v dev=1`) for the
   developer tools and integration tests.
5. **A Super Admin can see and export everything.** Every reveal, card view and export is in the audit log; give this role to very few people.
6. **No second login factor.** Acceptable while the app is on one PC only; needed before any network use.

## Tests of SPEC §15

| Group | Test |
|---|---|
| Normalization, national ID, phone, CSV, permission matrix, scope | `npm test` |
| Search, pagination, duplicates, scope, history, completeness, import, export, ID cards, official form | `npm run test:integration` |
| Login, lockout, roles by URL, photos, browse counts | `test:e2e` |
| Every page: access, 390px width, headers, outside requests (**new**) | `test:e2e:pages` |
| Backup → restore (**new**) | `test:backup` |
| Empty production system, key check, production check (Phase 12) | `npm test`, `npm run test:integration`, `test:backup`, `test:production` |
| Under 300 ms with 5,000 members | `test:perf` |
| Print view | `test:print` |
| Dark mode: the choice and where it is kept, no flash, the CSP nonce, WCAG AA contrast on every page (both themes), menus, dialog, drawer, charts, logo, print always light | `test:e2e:theme`, `test:e2e:pages` |
| Secretariat formation: leadership rule, scope placeholders, fields by role, full-ID print audit, sheet import A and D, print over two pages (Phase 13) | `npm test`, `npm run test:integration`, `test:e2e:formation`, `test:perf` |
