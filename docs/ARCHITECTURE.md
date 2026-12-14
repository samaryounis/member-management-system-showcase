# ARCHITECTURE — Asyut Party Membership System

Status: **draft for owner approval (Phase 1)**. `SPEC.md` wins wherever this file disagrees with it.
Items marked **[Q]** need an answer or approval; each has a proposed default that will be used if approved as-is.

---

## 0. Environment findings (Phase 0)

| Tool | Found | Spec | Result |
|---|---|---|---|
| Node.js | v26.13.1 | 20 or 22 | **Works** — see below |
| npm | 11.20.0 | — | Works, but blocks install scripts by default (see below) |
| git | 2.56.1 | — | OK (no `user.name`/`user.email` configured yet) |
| PostgreSQL | 16.16, service `postgresql-x64-16` running | 16 | OK |

**Node 26 smoke test** (throw-away project in a temp folder, not this repo):
`next@15.5.29` production build of an RTL Arabic page ✓ · `prisma@6.19.3` generate + client load ✓ · `sharp@0.35.6`
resize → WebP ✓. Declared engine ranges: Next 15 `>=20`, Prisma 6 `>=18.18`, sharp `>=20.9` — none excludes Node 26.
Conclusion: **Node 26 is not a problem.** Two version traps were found and will be handled in Phase 2:

1. **TypeScript must be pinned to `^5`.** `npm i typescript` now installs TypeScript 7, which Next.js 15 refuses
   ("TypeScript 7 is not supported by this version of Next.js").
2. **npm 11.20 blocks package install scripts** until approved. Prisma (`prisma`, `@prisma/client`, `@prisma/engines`)
   and `sharp` need theirs. Phase 2 will run `npm install-scripts approve …` once; the approval is saved in
   `package.json`, so a fresh clone works and the README will mention it.

Prisma 6 was confirmed to be the 6.19.x line (no Prisma 7). All versions will be pinned exactly in `package.json`.

---

## 1. Folder structure

```
asyut-members/
├─ prisma/
│  ├─ schema.prisma
│  ├─ migrations/
│  └─ seed/                     # seed.ts + synthetic data generators (names, IDs, phones)
├─ scripts/
│  ├─ db/create-db.sql          # Phase 0: database + role
│  ├─ generate-keys.ts          # fresh NATIONAL_ID_KEY / NATIONAL_ID_HMAC_KEY / ID_CARD_IMAGE_KEY
│  ├─ backup.ps1, restore.ps1, install-backup-task.ps1, backup-common.ps1, check-restore.ts
├─ storage/                     # git-ignored; PHOTO_DIR default = storage/photos, ID_CARD_DIR = storage/id-cards (encrypted)
├─ docs/                        # ARCHITECTURE.md, SECURITY_CHECKLIST.md
├─ tests/                       # *.test.ts run by `tsx --test` (node:test)
│  ├─ unit/                     # pure lib functions
│  └─ integration/              # against a separate test database (members_test)
└─ src/
   ├─ middleware.ts             # cookie presence → else redirect /login; CSP nonce
   ├─ app/
   │  ├─ layout.tsx             # <html lang="ar" dir="rtl">, font, toaster
   │  ├─ (auth)/login, (auth)/change-password
   │  ├─ (app)/layout.tsx       # requireUser() + AppShell (sidebar, top bar)
   │  ├─ (app)/page.tsx         # dashboard
   │  ├─ (app)/members/…, search/, browse/…, activities/…, reports/, import/,
   │  │   settings/…, users/…, audit/, account/
   │  ├─ forbidden/page.tsx
   │  └─ api/photos/[memberId], api/members/export, api/import/template, api/search/quick
   ├─ components/
   │  ├─ ui/                    # shadcn/ui (generated)
   │  ├─ layout/                # AppShell, Sidebar, TopBar, QuickSearch, Breadcrumb, UserMenu
   │  ├─ members/               # MemberForm, MembersTable, MemberHeaderCard, NationalIdField, PhotoUpload…
   │  ├─ activities/, charts/, settings/ (StructureManager), common/ (Pagination, StatCard, EmptyState, ConfirmDialog)
   ├─ lib/                      # pure, no DB, usable on client AND server, unit-tested
   │  ├─ arabic.ts, national-id.ts, phone.ts, csv.ts, format.ts (ar-EG numbers/dates), constants.ts
   │  ├─ permissions.ts         # roles, matrix, hasPermission, canExport, memberScopeWhere, isInScope
   │  ├─ crypto.ts              # import "server-only"
   │  └─ validation/            # shared Zod schemas: member, activity, user, structure, filters, import
   └─ server/                   # import "server-only" everywhere
      ├─ db.ts                  # Prisma singleton (plan says src/lib/db.ts; it lives here so it can never reach the client — [Q1])
      ├─ auth.ts, session.ts, audit.ts, env.ts (validated env), photos.ts
      ├─ members/  query.ts (buildMemberWhere), actions.ts, service.ts
      ├─ activities/, structure/, users/, import/, export/
      └─ stats/               # shared, dashboard, reports
```

Rules: `lib/` = pure functions only; anything touching DB, cookies, keys or files is in `server/` and imports `server-only`.
Server actions are thin: parse with Zod → `requirePermission` → scope check → service function → `logAudit` → `revalidatePath`.

---

## 2. Prisma schema (draft)

```prisma
generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["postgresqlExtensions"]
}

datasource db {
  provider   = "postgresql"
  url        = env("DATABASE_URL")
  extensions = [pg_trgm]
}

enum Role {
  SUPER_ADMIN
  ORG_ADMIN
  DATA_ENTRY
  READ_ONLY
}

enum Gender {
  MALE
  FEMALE
}

enum OccupationStatus {
  EMPLOYED
  STUDENT
  GRADUATE
  NOT_WORKING
  RETIRED
}

// بدون، متوسط، فوق متوسط، عالي، دراسات عليا
enum EducationLevel {
  NONE
  INTERMEDIATE
  ABOVE_INTERMEDIATE
  HIGHER
  POSTGRADUATE
}

enum MembershipStatus {
  ACTIVE
  INACTIVE
}

enum ActivityType {
  CONFERENCE
  EVENT
  MEETING
  TRAINING
  SEMINAR
  CAMPAIGN
  OTHER
}

enum ParticipationRole {
  ATTENDEE
  SPEAKER
  ORGANIZER
}

enum ConsentMethod {
  PAPER_FORM // استمارة ورقية موقعة
  OTHER      // أخرى
}

enum CorrectionStatus {
  OPEN
  DONE
  REJECTED
}

model User {
  id                 String    @id @default(cuid())
  username           String    @unique            // stored lowercase
  fullName           String
  passwordHash       String
  role               Role
  isActive           Boolean   @default(true)
  canExport          Boolean   @default(false)
  allCenters         Boolean   @default(false)
  mustChangePassword Boolean   @default(true)
  failedLoginCount   Int       @default(0)
  lockedUntil        DateTime?
  lastLoginAt        DateTime?
  createdAt          DateTime  @default(now())
  updatedAt          DateTime  @updatedAt

  centers          UserCenter[]
  sessions         Session[]
  membersCreated   Member[]         @relation("MemberCreatedBy")
  membersUpdated   Member[]         @relation("MemberUpdatedBy")
  activitiesCreated Activity[]
  attendanceAdded  MemberActivity[]
  auditLogs        AuditLog[]
  consentsRecorded Member[]         @relation("MemberConsentRecordedBy")
  membersMoved     MemberCenterHistory[]
  memberChanges    MemberChangeLog[]
  correctionsRequested DataCorrectionRequest[] @relation("CorrectionRequestedBy")
  correctionsHandled   DataCorrectionRequest[] @relation("CorrectionHandledBy")
}

model UserCenter {
  userId    String
  centerId  Int
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  center    Center   @relation(fields: [centerId], references: [id], onDelete: Restrict)
  @@id([userId, centerId])
  @@index([centerId])
}

model Session {
  id        String   @id @default(cuid())
  tokenHash String   @unique                      // SHA-256 hex of the cookie token
  userId    String
  expiresAt DateTime
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId])
  @@index([expiresAt])
}

model Center {
  id         Int        @id @default(autoincrement())
  name       String     @unique
  sortOrder  Int        @default(0)
  createdAt  DateTime   @default(now())
  updatedAt  DateTime   @updatedAt
  villages   Village[]
  members    Member[]
  activities Activity[]
  users      UserCenter[]
  movesFrom  MemberCenterHistory[] @relation("MoveFromCenter")
  movesTo    MemberCenterHistory[] @relation("MoveToCenter")
}

// Villages ARE the party units (SPEC §5): Member.partyUnitId → Village. Settings page «القرى / الوحدات الحزبية».
model Village {
  id             Int      @id @default(autoincrement())
  name           String
  nameNormalized String                            // for duplicate detection in CSV import
  centerId       Int
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  center         Center   @relation(fields: [centerId], references: [id], onDelete: Restrict)
  members        Member[]
  movesFrom      MemberCenterHistory[] @relation("MoveFromPartyUnit")
  movesTo        MemberCenterHistory[] @relation("MoveToPartyUnit")
  @@unique([centerId, nameNormalized])
}

// Personal place (محل الإقامة) reference lists — SPEC §5, §11. Inserted by migration 20261210090000_origin_places
// (source: docs/EGYPT_DISTRICTS.md); edited by Super Admin at /settings/origins.
model OriginGovernorate {
  id             Int              @id @default(autoincrement())
  code           String?          @unique @db.VarChar(20)   // "EGY.018" (CAPMAS / OCHA P-code)
  name           String           @db.VarChar(100)
  nameNormalized String           @unique
  sortOrder      Int              @default(0)
  districts      OriginDistrict[]
  members        Member[]
  // timestamps
}

enum OriginDistrictType { MARKAZ QISM CITY }            // مركز / قسم / مدينة

model OriginDistrict {
  id             Int                @id @default(autoincrement())
  governorateId  Int
  code           String?            @db.VarChar(20)
  type           OriginDistrictType
  name           String             @db.VarChar(100)
  nameNormalized String
  governorate    OriginGovernorate  @relation(fields: [governorateId], references: [id], onDelete: Restrict)
  members        Member[]
  @@unique([governorateId, type, nameNormalized])
  @@unique([governorateId, id])                      // target of Member's composite FK
  // timestamps
}

model PartyPosition {
  id        Int      @id @default(autoincrement())
  name      String   @unique
  sortOrder Int      @default(0)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  members   Member[]
}

model Committee {
  id        Int      @id @default(autoincrement())
  name      String   @unique
  sortOrder Int      @default(0)                   // not in spec; harmless, used by StructureManager reorder
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  members   Member[]
}

model Member {
  id                  String           @id @default(cuid())   // non-guessable URL id
  partyCode           String?          @unique @db.VarChar(20)  // optional; unique when set; keeps leading zeros; format = PARTY_CODE_PATTERN
  fullName            String
  nameNormalized      String
  nationalIdEncrypted String                                   // "v1:" + base64(iv|tag|ciphertext)
  nationalIdHash      String           @unique                 // HMAC-SHA256 hex
  nationalIdLast4     String           @db.Char(4)
  birthDate           DateTime         @db.Date
  gender              Gender
  phone               String           @db.VarChar(11)
  phone2              String?          @db.VarChar(11)
  // Personal place. Exactly one of originDistrictId / originDistrictOther (CHECK Member_originDistrict_one_chk);
  // the composite FK (originGovernorateId, originDistrictId) makes the district belong to the governorate.
  originGovernorateId Int
  originDistrictId    Int?
  originDistrictOther String?          @db.VarChar(100)         // «أخرى» text — change log: "changed" only
  originVillage       String?          @db.VarChar(100)         // free text — change log: "changed" only
  address             String?          @db.VarChar(200)
  // Party affiliation. centerId NULL = أمانة المحافظة (visible to all-centers users only: memberScopeWhere's
  // "centerId IN (...)" never matches NULL). partyUnitId needs a center (CHECK Member_partyUnit_needs_center_chk).
  centerId            Int?
  partyUnitId         Int?                                      // → Village of that center
  positionId          Int
  committeeId         Int?
  occupationStatus    OccupationStatus
  jobTitle            String?          @db.VarChar(120)
  employer            String?          @db.VarChar(120)
  university          String?          @db.VarChar(120)
  faculty             String?          @db.VarChar(120)
  academicYear        Int?             @db.SmallInt          // 1–7
  graduationYear      Int?             @db.SmallInt
  qualification       String?          @db.VarChar(120)
  educationLevel      EducationLevel?
  joinDate            DateTime         @db.Date
  status              MembershipStatus @default(ACTIVE)
  photoPath           String?                                  // file name only: "<uuid>.webp"
  idCardFrontPath     String?                                  // "<uuid>.enc", encrypted file; never printed or exported
  idCardBackPath      String?
  notes               String?          @db.VarChar(500)
  // Consent: all three set, or all three null (CHECK constraint added in the migration SQL).
  // Missing consent = consentDate IS NULL. Required on create; may be null after CSV import.
  consentDate         DateTime?        @db.Date
  consentMethod       ConsentMethod?
  consentRecordedById String?
  // Official membership form fields (formType, email, ID card dates, marital / military status,
  // political background, fee, attachments) + MemberSyndicate: see prisma/schema.prisma and
  // migration 20261209181200_official_form (SPEC §5). Not repeated here.
  createdById         String?
  updatedById         String?
  createdAt           DateTime         @default(now())
  updatedAt           DateTime         @updatedAt

  originGovernorate OriginGovernorate @relation(fields: [originGovernorateId], references: [id], onDelete: Restrict)
  originDistrict    OriginDistrict?   @relation(fields: [originGovernorateId, originDistrictId], references: [governorateId, id], onDelete: Restrict)
  center     Center?         @relation(fields: [centerId], references: [id], onDelete: Restrict)
  partyUnit  Village?        @relation(fields: [partyUnitId], references: [id], onDelete: Restrict)
  position   PartyPosition   @relation(fields: [positionId], references: [id], onDelete: Restrict)
  committee  Committee?      @relation(fields: [committeeId], references: [id], onDelete: Restrict)
  createdBy  User?           @relation("MemberCreatedBy", fields: [createdById], references: [id], onDelete: SetNull)
  updatedBy  User?           @relation("MemberUpdatedBy", fields: [updatedById], references: [id], onDelete: SetNull)
  consentRecordedBy User?    @relation("MemberConsentRecordedBy", fields: [consentRecordedById], references: [id], onDelete: Restrict)
  activities MemberActivity[]
  centerHistory      MemberCenterHistory[]
  changeLog          MemberChangeLog[]
  correctionRequests DataCorrectionRequest[]

  @@index([nameNormalized(ops: raw("gin_trgm_ops"))], type: Gin)
  @@index([partyCode(ops: raw("gin_trgm_ops"))], type: Gin)
  @@index([phone])
  @@index([centerId, nameNormalized])               // browse + duplicate-name warning
  @@index([partyUnitId])
  @@index([originGovernorateId, originDistrictId])
  @@index([positionId])
  @@index([committeeId])
  @@index([status])
  @@index([joinDate])
  @@index([occupationStatus])
  @@index([consentDate])                             // "consent missing" filter + completeness
}

// SPEC §6A — written in the same transaction as the member update; never edited or deleted.
model MemberCenterHistory {
  id            String   @id @default(cuid())
  memberId      String
  fromCenterId    Int?                             // NULL = أمانة المحافظة
  toCenterId      Int?                             // = fromCenterId for a unit-only move (CHECK uses IS DISTINCT FROM)
  fromPartyUnitId Int?
  toPartyUnitId   Int?
  movedAt       DateTime @default(now())
  movedById     String
  reason        String?  @db.VarChar(300)         // required by Zod when the center changes
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  member        Member   @relation(fields: [memberId], references: [id], onDelete: Restrict)
  fromCenter    Center?  @relation("MoveFromCenter", fields: [fromCenterId], references: [id], onDelete: Restrict)
  toCenter      Center?  @relation("MoveToCenter", fields: [toCenterId], references: [id], onDelete: Restrict)
  fromPartyUnit Village? @relation("MoveFromPartyUnit", fields: [fromPartyUnitId], references: [id], onDelete: Restrict)
  toPartyUnit   Village? @relation("MoveToPartyUnit", fields: [toPartyUnitId], references: [id], onDelete: Restrict)
  movedBy       User     @relation(fields: [movedById], references: [id], onDelete: Restrict)
  @@index([memberId, movedAt])
}

// SPEC §6A — one row per changed field. oldValue/newValue ONLY for fields in CHANGE_LOG_VALUE_FIELDS
// (src/lib/member-history.ts); every other field is stored with both values null.
model MemberChangeLog {
  id          String   @id @default(cuid())
  memberId    String
  changedById String
  changedAt   DateTime @default(now())
  field       String   @db.VarChar(40)            // Member field name, e.g. "positionId", "phone"
  oldValue    String?  @db.VarChar(300)           // readable text at change time (position name, not id)
  newValue    String?  @db.VarChar(300)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  member      Member   @relation(fields: [memberId], references: [id], onDelete: Restrict)
  changedBy   User     @relation(fields: [changedById], references: [id], onDelete: Restrict)
  @@index([memberId, changedAt])
}

// SPEC §6B
model DataCorrectionRequest {
  id            String           @id @default(cuid())
  memberId      String
  requestedAt   DateTime         @default(now())
  requestedById String
  description   String           @db.VarChar(1000)
  status        CorrectionStatus @default(OPEN)
  handledById   String?
  handledAt     DateTime?
  handlingNote  String?          @db.VarChar(500)
  createdAt     DateTime         @default(now())
  updatedAt     DateTime         @updatedAt
  member        Member           @relation(fields: [memberId], references: [id], onDelete: Restrict)
  requestedBy   User             @relation("CorrectionRequestedBy", fields: [requestedById], references: [id], onDelete: Restrict)
  handledBy     User?            @relation("CorrectionHandledBy", fields: [handledById], references: [id], onDelete: Restrict)
  @@index([status, requestedAt])
  @@index([memberId])
}

model Activity {
  id          String       @id @default(cuid())
  title       String       @db.VarChar(200)
  type        ActivityType
  date        DateTime     @db.Date
  centerId    Int?                                 // null = governorate-wide
  place       String?      @db.VarChar(200)
  description String?      @db.VarChar(2000)
  createdById String
  createdAt   DateTime     @default(now())
  updatedAt   DateTime     @updatedAt
  center      Center?      @relation(fields: [centerId], references: [id], onDelete: Restrict)
  createdBy   User         @relation(fields: [createdById], references: [id], onDelete: Restrict)
  attendees   MemberActivity[]
  @@index([date])
  @@index([type])
  @@index([centerId])
}

model MemberActivity {
  id                String            @id @default(cuid())
  memberId          String
  activityId        String
  participationRole ParticipationRole @default(ATTENDEE)
  addedById         String
  createdAt         DateTime          @default(now())
  updatedAt         DateTime          @updatedAt
  member            Member            @relation(fields: [memberId], references: [id], onDelete: Restrict)
  activity          Activity          @relation(fields: [activityId], references: [id], onDelete: Cascade)
  addedBy           User              @relation(fields: [addedById], references: [id], onDelete: Restrict)
  @@unique([memberId, activityId])
  @@index([activityId])
  @@index([memberId])
}

model AuditLog {
  id         BigInt   @id @default(autoincrement())
  actorId    String?
  action     String   @db.VarChar(64)              // e.g. "member.update", "nationalId.reveal"
  entityType String   @db.VarChar(32)
  entityId   String?
  summary    String   @db.VarChar(300)             // Arabic, never PII (party code allowed)
  details    Json?                                 // field names, counts, ids — never values
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt                   // spec: every table; never actually changes — [Q9]
  actor      User?    @relation(fields: [actorId], references: [id], onDelete: SetNull)
  @@index([createdAt])
  @@index([actorId, createdAt])
  @@index([action])
}
```

Notes:
- Members are **never hard-deleted** (only `INACTIVE`), so `Restrict` on member relations is safe.
- `pg_trgm` is created by `scripts/db/create-db.sql` as superuser and declared in the schema, so migrations stay consistent.
- Users are never deleted either (deactivate instead) so audit history keeps its actor.

---

## 3. Routes

### Pages (all under `(app)` require a session; each page also calls `requirePermission`)

| Route | Permission | Notes |
|---|---|---|
| `/login`, `/change-password` | public / session | change-password forced when `mustChangePassword` |
| `/` | dashboard.view | scope-aware stats |
| `/members` | member.view | paginated table + basic filters |
| `/members/new`, `/members/[id]/edit` | member.write | Read Only → `/forbidden` |
| `/members/[id]` | member.view + in scope | member file (§6) |
| `/members/[id]/print` | member.view + in scope | A4 print view |
| `/search` | member.view | advanced search, URL state |
| `/browse`, `/browse/[centerId]`, `/browse/[centerId]/members`, `/browse/[centerId]/[villageId]` | member.view + center in scope | `[villageId]` = `none` for "بدون قرية محددة"; `[centerId]` = `none` for «أمانة المحافظة» (all-centers users only) |
| `/browse/…/print` | member.view | printable list (code, name, village, position) |
| `/browse/[centerId]/formation` | member.view + center in scope | secretariat formation (leadership slots only, `formationPlan`) of a center (SPEC §7B); `none` → the governorate page |
| `/browse/governorate/formation` | member.view + all centers | formation at the governorate level; scoped users → `/forbidden` |
| `/browse/…/formation/print` | as the formation page | A4 landscape; `?hideEmpty=1`; `?fullId=1` (nationalId.reveal only) = one `formation.printFullId` audit row: level + count |

**Browse tree panel (SPEC §7A):** `src/app/(app)/browse/layout.tsx` (server) loads the scoped tree once — centers + villages
with counts from two `groupBy` queries (`centerId`, and `centerId, villageId` incl. null) — and renders the client component
`BrowseTree` beside `{children}`. Because a Next.js layout stays mounted across navigation between its child routes, clicking a
tree node (a normal `<Link>`) swaps only the main area: the tree keeps its expanded state, the URL changes, back/bookmarks work,
and no data is fetched twice. Expanded nodes and the search box are client state; "panel collapsed" is saved in
`localStorage` (a UI preference, no personal data). On narrow screens the same `BrowseTree` renders inside a shadcn `Sheet`
opened by a button and closed on node click. The current node is derived from the route params (`useParams`).
Counts are cached per request only; after a member edit `revalidatePath("/browse", "layout")` refreshes them.
| `/activities`, `/activities/[id]` | activity.view | |
| `/activities/new`, `/activities/[id]/edit` | activity.manage | Super/Org Admin |
| `/reports` | report.view | |
| `/import` (`?mode=formation`: formation sheet, SPEC §12A) | import | Super/Org Admin |
| `/settings/centers`, `/villages`, `/positions`, `/committees` | settings.manage | Super Admin |
| `/users`, `/users/new`, `/users/[id]` | users.manage | Super Admin |
| `/audit` | audit.view | Super Admin |
| `/corrections` | correction.handle | Super/Org Admin, scoped; filter status (default OPEN) + center |
| `/account` | session | change own password |
| `/forbidden` | — | 403 page |

### Server actions (in `src/server/**/actions.ts`)
auth: `login`, `logout`, `changePassword` · members: `createMember`, `updateMember`, `setMemberStatus`,
`uploadMemberPhoto`, `removeMemberPhoto`, `revealNationalId` (returns the ID once, audited) ·
history: `createCorrectionRequest`, `handleCorrectionRequest` (change-log and center-history rows are written inside
`updateMember` / `setMemberStatus` / photo actions, never by their own action) ·
activities: `createActivity`, `updateActivity`, `addAttendee`, `removeAttendee`, `previewBulkAttendees`, `confirmBulkAttendees` ·
structure: `createItem`, `renameItem`, `reorderItems`, `deleteItem` (one generic set, typed by kind), `previewVillagesCsv`, `confirmVillagesCsv` ·
users: `createUser`, `updateUser`, `resetUserPassword`, `endUserSessions` ·
import: `previewMemberImport`, `confirmMemberImport`; formation sheet (SPEC §12A): `previewFormationImport`, `confirmFormationImport`,
`formationUnregistered` (D: returns the CSV text, the browser saves it).

### API routes (only where a server action can't do the job)
| Route | Why an API route |
|---|---|
| `GET /api/photos/[memberId]?size=thumb\|full` | binary image response; login + scope check; `Cache-Control: private, no-store` |
| `GET /api/id-cards/[memberId]/front\|back` | decrypted ID card image; member.viewIdCardImages + scope; audited per request; `no-store` |
| `GET /api/members/export?…filters` | file download (CSV with BOM); audited |
| `GET /api/browse/export?centerId&villageId` → same handler as above with fixed filters |
| `GET /api/import/template` | file download |
| `GET /api/search/quick?q=` | called on every keystroke (debounced); GET is simpler to cancel than an action |

Import preview state between "preview" and "confirm": the validated rows are kept server-side in a short-lived
`ImportBatch` record **[Q2]** — or re-validated from the re-uploaded file. Proposed: re-upload + re-validate on confirm
(no extra table, no member data stored outside `Member`). The client keeps the `File` object, so the user does not pick it twice.

---

## 4. Authentication, authorization, scope, audit

### Authentication
- Login: Zod-validate → find user by lowercase username → if locked (`lockedUntil > now`) or inactive or wrong password →
  the same generic message "اسم المستخدم أو كلمة المرور غير صحيحة". On wrong password: `failedLoginCount++`; at 5 →
  `lockedUntil = now + 15 min`, counter reset. bcrypt compare runs even for unknown users (dummy hash) so timing doesn't reveal usernames.
- Success: random 32-byte token (base64url) → cookie `sid` (`httpOnly`, `SameSite=Strict`, `Secure` in production, `Path=/`,
  max-age 8 h); DB stores only `sha256(token)`. Expiry is **absolute 8 h** from login (not sliding) **[Q3]**.
- `getCurrentUser()` wrapped in React `cache()` → one DB query per request: session by hash, join user + centers,
  rejects expired sessions or inactive users. Expired sessions are deleted lazily and by a cleanup on login.
- Password change / reset, role or scope change, deactivation → all that user's sessions are deleted.
- `middleware.ts` only checks the cookie exists (fast redirect); the real check is always `requireUser()` on the server.
- CSRF: `SameSite=Strict` + Next.js server actions' built-in Origin check; API routes that change data: none (all GET routes are read-only).

### Authorization
`src/lib/permissions.ts` defines `Permission` strings and one matrix `Record<Role, Set<Permission>>` copied from SPEC §4.
- `hasPermission(user, p)`; `canExport(user)` = Super Admin, or Org Admin with `canExport`.
- `requirePermission(p)` in every page/action/route → redirect `/forbidden` (pages) or 403 (API) / thrown error (actions).
- Field-level rules applied in the **data-shaping layer** (`toMemberDTO(member, user)`), not just the UI:
  phones removed for Read Only, notes removed for Read Only, national ID always masked unless revealed via the audited action.
- Super Admin can't change own role or deactivate self (checked in `updateUser`).
- Data Entry "record attendance only" = can add/remove attendees, can't create/edit activities **[Q4]**.

### Scope
- `memberScopeWhere(user)`: Super Admin or `allCenters` → `{}`; otherwise `{ centerId: { in: user.centerIds } }`;
  empty list → `{ id: { in: [] } }` (matches nothing — deny by default).
- `buildMemberWhere(filters, user)` always ANDs the scope in; list, search, browse, quick search, reports, dashboard
  and export all use it, so scope can't be forgotten in one place.
- Single-record access (`/members/[id]`, edit, print, photo route, status, attendance) goes through `loadMemberInScope`:
  id not found → 404; member in a center outside the user's scope → `/forbidden` (403 for the photo route, an Arabic error
  for actions). Changed in Phase 6 to match the plan's done-criterion ("Data Entry … gets `/forbidden`"); member ids are
  random cuids, so this reveals nothing about which ids exist.
- Create/update: the chosen `centerId` must be in scope (and a member can't be moved out of the user's scope).
- Activities: scoped users see activities whose `centerId` is in scope **or** null (governorate-wide); attendee lists and
  attendee counts only include members in their scope **[Q5]**.
- Duplicate check (§5.2) runs **without** scope, but the response links to the existing member only if it is in scope.

### Audit
`logAudit({ actor, action, entityType, entityId, summary, details })`. Called inside the same transaction as the change
where possible. `details` may contain: changed **field names**, counts, ids, enum values (e.g. new status), file name for import.
Never: names, phones, national IDs, notes, addresses, free-text search terms. Failed logins: store the username only if it
belongs to an existing user (avoids storing a password typed in the username box). Export filter details: keys and
structural ids are kept (centerId, positionId, status…), free-text values (name, phone, national ID, code) become `"[set]"` **[Q6]**.

---

## 5. National ID encryption design

Keys from `.env`, validated at startup by `src/server/env.ts` (Zod): each must decode from base64 to exactly 32 bytes,
and the two must differ; the app refuses to start otherwise. `scripts/generate-keys.ts` uses `crypto.randomBytes(32)`.

| Column | How |
|---|---|
| `nationalIdEncrypted` | AES-256-GCM, fresh 12-byte random IV per write, 16-byte auth tag. Stored as `v1:` + base64(`iv ‖ tag ‖ ciphertext`). AAD = `"member.nationalId.v1"`. The `v1` prefix allows key rotation later (re-encrypt script). |
| `nationalIdHash` | HMAC-SHA256 with `NATIONAL_ID_HMAC_KEY` over the normalized 14 Latin digits, hex. Unique index → duplicate block and exact search without decrypting. |
| `nationalIdLast4` | last 4 digits, for display. |

Masked display `2980*******123` (spec §6): first 4 digits = century digit + YY + first month digit, all derivable from
`birthDate`; last 3 from `nationalIdLast4`. So the **masked form never needs decryption**. Decryption only happens in
`revealNationalId`, full-ID print and Super Admin export with the ID column — each audited.

Input normalization: Arabic-Indic digits → Latin, strip spaces/dashes, then validate (§5.1): 14 digits, century 2|3,
real date not in the future, governorate code in {01–04, 11–19, 21–29, 31–35, 88 (born abroad)}, gender from the 13th digit,
age ≥ 18 on the join date. The 14th check digit is **not** validated (the algorithm is not officially published) **[Q7]**.

ID card images use a third key, `ID_CARD_IMAGE_KEY`, checked when an image is saved or opened (it must differ from the two above);
losing it makes every stored card image unreadable.

**Key-loss warning (for README):** losing `NATIONAL_ID_KEY` makes every stored national ID unreadable. The keys must be backed up
separately from the database backup (e.g. a printed copy in a safe), never in the same place.

---

## 6. Other design decisions

- **Search:** names are matched per normalized token with `nameNormalized ILIKE '%tok%'` (Prisma `contains`), served by the
  trigram GIN index; party code → exact when it matches `PARTY_CODE_PATTERN`, `startsWith` for 3–5 digits; phone → exact on
  normalized 11 digits; national ID → HMAC exact. Quick-search type detection order (after Arabic-Indic → Latin digits):
  14 digits → national ID · 11 digits starting `01` → phone · `PARTY_CODE_PATTERN` (now `^\d{6}$`) → code · 3–5 digits → code prefix · else → name.
- **ID card images:** `src/lib/file-crypto.ts` (AES-256-GCM, file = `IDC1` ‖ iv ‖ tag ‖ ciphertext, the file name as AAD),
  `src/server/id-cards.ts` (store / read / overwrite + delete), `src/server/members/id-card-service.ts` (view, delete, audit).
  Uploads travel with the member form, so they are part of the same save: new files are written first and removed if the
  transaction fails; replaced files are removed after the commit, with the row locked so two saves can't orphan a file.
  `src/server/images.ts` holds the checks shared with photos (magic bytes, size, re-encode). One save can reach ~13 MB, so
  `next.config.ts` raises both the server-action limit and `middlewareClientMaxBodySize` (default: cut at 10 MB) to 14 MB.
- **Activities (Phase 8):** `src/server/activities/` (service = writes + audit, queries = scoped reads, actions). Who sees an activity:
  `canSeeActivity` / `activityScopeWhere`; who edits it: `isInScope` on its center (governorate-wide → all-centers users only);
  attendance: the member must also be in scope. The unique pair (member, activity) stops double rows. Bulk confirm re-checks the
  pasted text, never the preview; a code outside the scope gets the same answer as an unknown one. Browser test:
  `npm run test:e2e:activities`.
- **Relevance order:** `src/server/members/relevance.ts` ranks one page of ids in SQL (`CASE` tiers). Its WHERE is translated (`where-sql.ts`) from
  the object `buildMemberWhere` returns, so scope and filters exist once; the translator throws on a filter it doesn't know.
  **A new filter in `buildMemberWhere` must be added to its column list** (the integration test compares both results).
- **One member query (Phase 7):** `buildMemberWhere(user, filters)` in `src/server/members/query.ts` is the only place that
  turns filters into a Prisma `where`; `/members`, `/search`, quick search, browse lists/print and the CSV export all use it,
  and it always ANDs the user's scope (a filter can only narrow it). Filters live in the URL (`src/lib/validation/member-filters.ts`
  parses them and ignores bad values instead of erroring). Rules: phone search needs `member.viewPhone` (Read Only gets *no*
  results, never "all"); an unrecognized digit string matches nothing; `center=none` (أمانة المحافظة) only for all-centers users;
  `/search` runs only after «بحث» (`run=1`). Measured with 5,000 members: every query < 100 ms (`npm run test:perf`, limit 300 ms).
- **Browse (SPEC §7A):** `/browse` → `/browse/{center}` (villages) → `/browse/{center}/{village|none}`, plus
  `/browse/{center|none}/members`; `…/print` gives the printable list (code, name, village, position, status — never ID or
  phone; capped at 5,000 rows). The tree panel lives in `browse/layout.tsx`, so it keeps its state between pages; collapsed state in
  `localStorage["browse-tree-collapsed"]`, a drawer under `lg`. Out-of-scope groups → `/forbidden`, unknown → 404.
  Export (`/api/browse/export`) needs `canExport`, writes a `member.export` audit row (filter values typed by the user are
  logged as `[set]`), and outputs fixed default columns with Excel formula-injection protection; the column picker is Phase 10.
- **Members CSV import:** `src/lib/validation/member-import.ts` (pure) holds the columns and turns a row into the input of the member
  form, so `parseMemberForm` is the only set of rules. `src/server/import/members-import.ts` adds scope and duplicates. Confirm
  sends the file again with the preview's `token` (SHA-256 of what would be saved); a different result is refused. All rows go in
  one transaction (10,000 rows ≈ 13 s on the dev PC). Tests: `member-import.test.ts` (unit, integration), `npm run test:e2e:import`.
- **Formation sheet import (SPEC §12A):** `src/lib/formation-import.ts` (pure) reads the sheet and maps slot texts with
  `formationSlotIndex(formationPlan(...))`, so the import and the formation page share one definition of the slots.
  `src/server/import/formation-import.ts` matches by national ID hash and only writes `committeeId`, `committeeCenterId`,
  `committeeRoleId` (guarded by `updatedAt`, change log per member, one `formation.import` audit row). Same preview → token →
  confirm design as the members import; D returns the CSV to the browser and keeps nothing.
- **Dark mode (owner, 2026-12-13; SPEC §3):** `src/lib/theme.ts` holds the choice names and `THEME_SCRIPT`, a few lines
  of plain JS that the root layout puts in `<head>` with the request's CSP nonce (read from `x-nonce`), as the script's
  text (not `dangerouslySetInnerHTML`, which stays banned in `src/`; a unit test checks the text needs no escaping). It reads
  `localStorage.theme` and `prefers-color-scheme` and sets the `dark` class on `<html>` before the first paint, then keeps
  it right on a device change, a choice in this tab (event `app-theme-change`) or in another tab (`storage`). It is the
  only code that sets the class; the header toggle (`components/theme/`) only stores the choice. No package (next-themes
  would do the same with more code). The colours are CSS variables: `.dark` overrides them inside `@media screen`, so print
  is always light, and `.theme-light` puts the light ones back on the print sheets. Tailwind's `dark:` variant follows the
  same rules (screen only, never inside `.theme-light`). `text-primary` uses `--primary-text` (the red, or a light red
  in dark mode), so red fills keep the party red while red text stays readable.
- **Villages CSV import:** `/settings/villages`, columns `center,village` (Arabic header and `;` accepted, UTF-8 only, ≤ 1 MB /
  3,000 rows). Preview lists every rejected row with its reason; confirm re-uploads the same file, re-validates and adds the
  valid rows in one transaction (audited as `village.import`).
- **Party code constant:** `src/lib/constants.ts` exports `PARTY_CODE_PATTERN` (+ an Arabic example/hint string used in
  form messages). Zod schemas, quick search, CSV import and the seed all import it — changing the format = editing one line.
  The column is `VarChar(20)` text, so a future longer or alphanumeric format needs no migration.
- **Consent:** create form requires consent date (not in the future) + method (استمارة ورقية / أخرى);
  `consentRecordedById` is set by the server to the current user, never taken from the form.
  CSV import allows it empty. A member with `consentDate = null` shows a "الموافقة غير مسجلة" badge in the member
  file header and print view, and advanced search gets a "consent missing" filter so staff can work through the list.
  Edit can record consent but not remove it (withdrawal of consent is a legal process — listed as a known limitation).
  Recording consent is audited (field names only) and goes into the change log (date + method values).
  A DB CHECK constraint (added by hand to the migration SQL) enforces "all three consent columns set, or none".
- **Change log (SPEC §6A):** `src/lib/member-history.ts` (pure, unit-tested) exports `CHANGE_LOG_VALUE_FIELDS` — the
  allow-list of fields whose values may be stored — and `diffMember(before, after, labels)` which returns one entry per
  changed field, with values **only** for allow-listed fields. Anything not on the list (including any field added to
  `Member` in future) is automatically treated as sensitive: safe by default. Foreign keys are stored as readable names
  (looked up before the transaction); dates as `YYYY-MM-DD`; enums as their code (translated to Arabic on display).
  `updateMember` runs: load current row (in scope) → diff → one `$transaction` doing the update, `MemberChangeLog.createMany`,
  `MemberCenterHistory.create` if center/village changed, and `logAudit` (field names only).
- **Center moves:** the member form shows a required "سبب النقل" field as soon as the center differs from the saved one;
  Zod enforces it on the server. The target center must be in the user's scope.
- **Correction requests:** recorded from the member file (dialog), handled on `/corrections`. Handling is one update with
  `where: { id, status: "OPEN" }`, so two admins can't handle the same request twice. Description text is never put in
  `AuditLog`. The OPEN count for the sidebar badge is a scoped `count()` in the app-shell layout.
- **Dashboard completeness (SPEC §9):** one scoped `count()` per item (about 15 ms together with 5,000 members). What "missing"
  means lives in **one** place (`src/server/members/completeness.ts`), a Prisma `where` used by the counts, the daily
  history and the `/search?missing=` filter, so the dashboard % and the list can't disagree (tested against hand-written SQL).
- **Statistics (Phase 9):** `src/server/stats/`. Every function starts from `buildMemberWhere`; raw SQL (months, attendance) gets
  the same object through `where-sql.ts`, so scope is never written twice. Dashboard charts are Recharts with a table of the same
  numbers; `/reports` uses tables with CSS bars, because browser charts don't resize for paper. Tests: `stats.test.ts`,
  `npm run test:e2e:dashboard`, `npm run test:perf`.
  Members per village are in `/reports` (center of the filter, or picked with `?vc=`, checked against scope).
- **Card trends:** `src/server/stats/trends.ts`. `CompletenessDaily` (day, center, total, complete) is filled by the first dashboard
  visit of the day (`ON CONFLICT DO NOTHING`), so no scheduled job is needed; a month uses its latest recorded day.
- **Backups (SPEC §13A, Phase 11):** PowerShell scripts only. Encryption: **7-Zip** (`7z a -t7z -mhe=on -p…`, AES-256,
  file names hidden) — free, widely available, and a backup can be opened on any Windows PC without this app.
  7-Zip reads the password from its standard input, so it is never on a command line or on disk (Q17, approved). The `pg_dump`/`pg_restore` password comes from `DATABASE_URL` via the `PGPASSWORD`
  environment variable of the child process only. Task Scheduler task: daily 02:00, "run whether user is logged on or not",
  "run as soon as possible after a missed start". New `.env` keys: `BACKUP_PASSWORD`, `BACKUP_EXTERNAL_DIR`, `BACKUP_KEEP_DAYS=30`.
  Images are copied before and after the dump, so every image named in the dump is in the backup. The log is read by
  `src/lib/backup-log.ts` for the dashboard warning. `restore.ps1 -Real` works only on an empty database and empty image folders.
  Test: `npm run test:backup`.
- **Page sweep:** `npm run test:e2e:pages` lists every page and API route with its permission; a new route must be added there.
- **localhost only:** `dev` and `start` use `-H localhost`. Network use needs HTTPS first (the session cookie is `Secure`).
  "Minimum attended activities" → Prisma `groupBy … having _count >= n` returns member ids, then `id IN (…)`; if that is too
  slow at 20k, a `Prisma.sql` subquery replaces it. Sort by activity count → `orderBy: { activities: { _count } }`.
- **Photos:** validated by magic bytes (not just MIME/extension), ≤ 3 MB, `sharp` → 600×600 max WebP (EXIF stripped by
  re-encoding) + a 96×96 thumbnail `<uuid>_t.webp` for lists/quick search. Written to a temp name then renamed; the old files
  are deleted after the DB update commits.
- **Dates:** `@db.Date` columns; "today" computed in `Africa/Cairo`. Display via `Intl` `ar-EG`.
- **CSP:** see [Q8].
- **Tests:** unit tests need no DB; integration tests use a separate `members_test` database (`TEST_DATABASE_URL`) that the test
  runner migrates and seeds with a small fixture.
  End-to-end checks run over plain HTTP against a running build: `npm run test:e2e` (pages, roles, scope, audit) and
  `npm run test:e2e:members` (calls the member server actions exactly as the browser does, then deletes what it created).
  Build them into a separate folder so a running `npm run dev` is not disturbed:
  `NEXT_DIST_DIR=.next-test npm run build`, then `NEXT_DIST_DIR=.next-test npm start` (`.next-*/` is git-ignored).
- **Seed demo users** (passwords from `.env`): `admin` (Super Admin), `org` (Org Admin, all centers, `canExport` on),
  `entry` (Data Entry, ديروط only), `viewer` (Read Only, منفلوط only) — covers the scope tests in SPEC §15.
- **Synthetic national IDs:** valid format, serial digits 10–11 = `99` (clearly fake), realistic birth dates (18–75 years old at join date).
- **Synthetic party codes:** random unique 6-digit strings (leading zeros included) generated from `PARTY_CODE_PATTERN`'s length.
  ~90% of seeded members get consent (mostly PAPER_FORM), ~10% none, so the badge and filter can be tested.
  Seed also adds realistic gaps for the completeness widgets (no photos at all in seed, ~60% with phone2, ~85% with a village),
  ~300 center/village moves with change-log rows, and ~20 correction requests in mixed statuses.

---

## 7. Decisions (approved by the owner on 2026-12-09)

All proposed defaults below were approved, except these, which the owner changed:
- **Q10:** party name = **المنظمة السياسية** (`PARTY_NAME` in `src/lib/constants.ts`).
- **Q11:** party codes already exist and are typed by staff. Current format: exactly 6 digits (e.g. `048213`), stored as text.
  Not final → single constant `PARTY_CODE_PATTERN`. Quick search: 6 digits = code, 11 digits starting `01` = phone, 14 digits = national ID.
- **Q13:** consent required on create; optional on CSV import, with a "consent missing" badge on the member file.
- **Q16:** git identity configured by the owner.

Additions requested by the owner on 2026-12-09 (second round) — **approved 2026-12-09**, with proposed defaults 1–8
(consentRecorded replaced by consentDate; reason required for center change; party code + consent values logged,
birth date / gender treated as sensitive; names stored at change time; requestedById + handlingNote added;
Data Entry records requests, Super/Org Admin handle; move timeline visible to all viewers, reason hidden from Read Only):
member center history, member change log, consent method + recorder, data correction requests, dashboard data completeness
+ members per village + missing-data list, encrypted daily backups (SPEC §6A, §6B, §9, §13A). The system stays Asyut-only:
no governorate level was added anywhere. Build phases: history, change log, consent and corrections in **Phase 6**
(`/corrections` page with it); dashboard additions in **Phase 9**; backups in **Phase 11**.
- **Q17:** backup encryption = **7-Zip** (AES-256, file names hidden) — approved.
- **Browse tree panel** (SPEC §7A) — requested and approved 2026-12-09; built in **Phase 7** with the browse pages.

Original questions, kept for the record:

| # | Question | Proposed default |
|---|---|---|
| Q1 | Plan puts the Prisma singleton in `src/lib/db.ts`; I'd put it in `src/server/db.ts` so it can never be bundled for the browser. | `src/server/db.ts` |
| Q2 | Import preview → confirm: keep validated rows server-side, or re-validate on confirm? | Re-upload + re-validate on confirm |
| Q3 | Session expiry absolute (8 h from login) or sliding (8 h since last use)? | Absolute |
| Q4 | Data Entry "record attendance only": may they also **remove** attendees? Create activities? | Add + remove attendees; no create/edit |
| Q5 | Scoped users and governorate-wide activities: see the activity, but only attendees from their own centers? | Yes |
| Q6 | Spec says exports are audited "with filters", but filters can contain names / national IDs. | Keep filter keys, replace free-text values with `[set]` |
| Q7 | Validate the national ID's last check digit? | No (format, date, governorate, century, gender only) |
| Q8 | **CSP `'self'` only conflicts with Next.js**: Next 15 injects inline hydration scripts, and Recharts/Radix use inline `style` attributes. Strict `script-src 'self'` would break every page. | `script-src 'self' 'nonce-…' 'strict-dynamic'` (per-request nonce from middleware), `style-src 'self' 'unsafe-inline'`, everything else `'self'`, `frame-ancestors 'none'`. Dev only adds `'unsafe-eval'`. |
| Q9 | Spec requires `updatedAt` on every table; `AuditLog` is append-only. | Keep it (follows spec), never updated |
| Q10 | **Party name** for the header and printed form — the spec never gives it. | Constant `PARTY_NAME` in `src/lib/constants.ts`, placeholder "اسم الحزب" until you provide it |
| Q11 | **Party code format** — needed to detect codes in quick search and to validate. Only example: `AST-00123`. Typed manually or auto-generated? | Typed manually; pattern `^[A-Z]{2,5}-?\d{1,8}$` |
| Q12 | Full name: spec label says رباعي (4 parts) but the rule says "at least 3 words". | At least 3 words (the rule) |
| Q13 | **Member consent** (SPEC §13, Law 151/2020): add `consentRecorded Boolean` + `consentDate` to `Member`, required when creating? Not in §14. | Add both, required on create and import |
| Q14 | Print-form signature lines — whose? | توقيع العضو، أمين المركز، ختم الحزب |
| Q15 | Quick search and default lists include INACTIVE members (with a badge)? | Yes; status filter available |
| Q16 | Git has no `user.name`/`user.email` on this machine, so phase commits can't be made yet. | You set them (see report) |
