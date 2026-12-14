# Membership Management System — Asyut

A secure, Arabic-first web app for managing the members of **a political organization's governorate office in Asyut, Egypt**: 5,000+ members across 13 centers and their villages.

Before this system, membership lived on paper forms and scattered Excel files. Now it is one searchable, auditable, encrypted system that runs entirely on the office PC.

> **Showcase copy.** The organization's name and logo were replaced with neutral placeholders ("المنظمة السياسية" and a demo emblem). Every member, phone number and national ID in this repository is **fake** test data.

<!-- Demo video: drag the MP4 into this README on GitHub to embed it here. -->

---

## Features

- **Member files** that follow the official paper membership form section by section, with an **A4 print** layout.
- **Browse** by center → village → members, with a tree panel.
- **Arabic-aware search**: spelling variants match (`أحمد` / `احمد`, `عبدالله` / `عبد الله`), with trigram ranking (`pg_trgm`) and quick lookup by party code, phone or national ID.
- **45 specialized secretariats**, with a printable leadership **"formation" page** for every center.
- **CSV import** with a **preview of every error before anything is saved**, plus CSV export (formula-injection safe).
- **Activities and conferences** with attendance, including bulk attendance by pasting codes.
- **Dashboard and reports**, built with Recharts.
- **Full Arabic RTL UI**, dark mode, mobile friendly, and **WCAG AA** contrast checked automatically on every page.

## Security: the core of the project

| | |
|---|---|
| 🔐 **Encryption at rest** | National IDs and ID-card images are encrypted with **AES-256-GCM**. An HMAC of the national ID allows exact lookup and duplicate detection without decrypting. |
| 👥 **4 roles + scope** | Super Admin, Organization Admin, Data Entry and Read Only. Each user sees **only their assigned centers**, and this is enforced on the server for every query, not just hidden in the UI. |
| 📜 **Audit log** | Every sensitive action is recorded: logins, exports, revealing a national ID, edits. The log stores **field names only, never values**. |
| 💾 **Encrypted backups** | Daily encrypted backup (PowerShell + 7-Zip) to an external drive, with **automatic restore tests**. |
| 🗝️ **Key check** | The app **refuses to start** with the wrong encryption keys, so it can never write data that its own keys can't read. |
| 🧱 **Hardened web layer** | Middleware with a strict **CSP** (per-request nonce), server-side sessions, login lockout after repeated failures, and Zod validation of user input. |
| 🏠 **Local only** | Runs on `localhost` on the office PC. **No external services**, no cloud, no telemetry. |

See [`docs/SECURITY_CHECKLIST.md`](docs/SECURITY_CHECKLIST.md) for the full checklist and the accepted risks.

## Architecture

```mermaid
flowchart RL
  B["Browser"] --> M
  subgraph APP["Next.js 15 app (localhost)"]
    M["Middleware<br/>CSP + sessions"] --> P["Pages + Server Actions<br/>(App Router)"]
    P --> S["Security core<br/>scope checks + encryption"]
  end
  S --> DB[("PostgreSQL 16<br/>pg_trgm")]
  S --> FS["Encrypted file storage<br/>(photos, ID cards)"]
  S --> K[".env keys"]
  subgraph WIN["Windows Task Scheduler"]
    T1["Daily encrypted backup → external drive"]
    T2["Auto-start at logon"]
  end
  DB -.-> T1
```

Details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Tech stack

| Layer | Tools |
|---|---|
| App | Next.js 15 (App Router, Server Actions), React 19, TypeScript |
| UI | Tailwind CSS, shadcn/ui (Radix), Recharts, lucide icons |
| Data | PostgreSQL 16 (`pg_trgm` search), Prisma ORM, Zod |
| Testing | Node test runner, Playwright |
| Operations | PowerShell + 7-Zip backups, Windows Task Scheduler |

## How it was built

1. I wrote the full **specification** ([`SPEC.md`](SPEC.md)) and split the work into **13 phases** ([`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md)).
2. I built it with **Claude Code** as my AI pair programmer, and **reviewed and tested every phase** before moving on.
3. I developed it with **fake data only**.

**Results**

- **300+ automated tests, all passing:** 170 unit tests, 139 integration tests against a real PostgreSQL database, and browser end-to-end suites (auth, search, import, formation, theme and contrast, backup and restore, and more).
- **Every database query under 300 ms** with 5,000 members (`npm run test:perf`).

## Running it locally

Requirements: Node.js 22+, PostgreSQL 16, and 7-Zip for backups.

```bash
npm ci
cp .env.example .env          # then fill in the DB password and seed passwords
npm run keys -- --write       # generates the encryption keys into .env
npx prisma migrate deploy
npm run db:seed               # fake demo data
npm run dev                   # http://localhost:3000
```

```bash
npm run typecheck && npm run lint && npm test   # unit tests
npm run test:integration                        # needs PostgreSQL
```

The full step-by-step guide (Arabic + English) is in [`docs/SETUP.md`](docs/SETUP.md). It covers the database user, demo accounts, backups, production setup on Windows and common problems.

## Documentation

| File | What it covers |
|---|---|
| [`SPEC.md`](SPEC.md) | Full functional and security specification |
| [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) | The 13 phases and what each one delivered |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Architecture decisions |
| [`docs/SECURITY_CHECKLIST.md`](docs/SECURITY_CHECKLIST.md) | Security checklist and accepted risks |
| [`docs/RESTORE_TEST.md`](docs/RESTORE_TEST.md) | How backup restores are tested |
| [`docs/SETUP.md`](docs/SETUP.md) | Installation and operations guide |

---

Built by **Samar Younis**, third-year Computers & Information student.
Questions or feedback? Open an issue or reach out on LinkedIn.
