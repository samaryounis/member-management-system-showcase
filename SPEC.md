# SPEC — Asyut Party Membership System (نظام عضوية الحزب — محافظة أسيوط)

> Read this whole file before writing code. Follow `IMPLEMENTATION_PLAN.md` phase by phase.
> When something here is unclear, ask before guessing.

## 1. Purpose

A private web application used by authorized party staff in **Asyut Governorate only** to:

- keep one complete, organized record for every party member in Asyut, grouped by **center (مركز)**;
- find any member in seconds and open their full **member file (استمارة العضو)**: photo, contact info, national ID, party code, party position, center, work or study, join date, and every event and conference they attended;
- record party activities (events, conferences, meetings, trainings) and who attended each one;
- produce aggregate reports for party leadership.

Expected size: about 5,000 members, growing. Everything must stay fast at 20,000+.

**Fixed to Asyut (the party side).** The party organization is always أسيوط: the governorate name is a constant
(`أسيوط`) shown in the header and on printed forms, never chosen. The party structure is:
**أمانة المحافظة → Center (optional) → Village = party unit (optional)**. A member's **personal** place (where they live
or come from) is separate and may be any governorate of Egypt (§5).

This is a real application: real database, authentication, validation and permissions — not a mockup.

## 2. Technology Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 15 (App Router) + TypeScript (strict) |
| Styling / UI | Tailwind CSS 3.4 + shadcn/ui, Lucide icons |
| Database | PostgreSQL 16 + Prisma 6 (do **not** use Prisma 7) |
| Validation | Zod (shared between client and server) |
| Charts | Recharts |
| Auth | Custom session auth: bcrypt + DB sessions (no third-party auth service) |
| Images | `sharp` for resizing and stripping metadata from member photos |
| Tests | `node:test` via `tsx` for logic; Playwright optional for UI |
| Language | Arabic, RTL, everywhere (`<html lang="ar" dir="rtl">`) |

Development OS: **Windows + PowerShell**. Scripts must work in PowerShell (no bash-only commands in `package.json`).

## 3. Design

- **Theme: "white and red"**, from the party logo colours. Tokens live in `src/app/globals.css` (hex in comments).
  - **Sidebar:** white, thin light border (`#E6E2DD`) on its inner edge, charcoal text `#1F1F1F`.
    Active item: light red tint `#FBEAEA`, red text `#B3261E`, red bar on its right (start) edge. Hover: light gray `#F0EEEB`.
  - **Primary** (main buttons, links, focus rings): red `#B3261E`, hover `#8F1D17`, white text on it.
  - **Page background:** warm light gray `#F7F5F2`. **Cards:** white, subtle shadow, rounded corners.
    Secondary text: `#5E5955`.
  - **Secondary accents:** gold `#E8A33D` (fills only, with charcoal text; gold-coloured text uses `#7A4F08`)
    and green `#2E7D32`.
  - **Status badges:** active = green (`#2E7D32` on `#EDF6EE`), inactive = gray (`#4A4643` on `#EEEBE7`),
    warning = gold (`#7A4F08` on `#FDF3E2`), problem = red (`#B3261E` on `#FBEAEA`).
  - **Destructive actions** (delete, end sessions, deactivate): **outlined** red button (white fill, red border and
    text) plus a confirmation dialog, so "delete" is never confused with a filled red "save".
  - **Login / change-password:** light page `#F7F5F2`, logo on top without a card, white card for the form.
  - **Charts (Phase 9):** red `#B3261E`, charcoal `#1F1F1F`, gold `#E8A33D`, green `#2E7D32`, gray `#8C8781`
    (tokens `--chart-1..5`). Gold is below 3:1 on white, so gold bars/slices get a darker outline (`#B07A1E`) and
    values are labelled in charcoal text. A sixth slice (top 5 centers + أخرى) is light red `#F0B8B3` with a red outline.
  - **Contrast (WCAG AA, checked):** `#1F1F1F` on `#F7F5F2` 15.2 · on white 16.5 · white on `#B3261E` 6.5 ·
    white on `#8F1D17` 8.9 · `#B3261E` on `#FBEAEA` 5.6 · on white 6.5 · on `#F7F5F2` 6.0 · `#5E5955` on
    `#F7F5F2` 6.4 · on white 6.9 · on `#EFECE8` 5.9 · `#2E7D32` on white 5.1 · on `#EDF6EE` 4.6 ·
    `#1F1F1F` on `#E8A33D` 7.6 · `#7A4F08` on `#FDF3E2` 6.5 · `#4A4643` on `#EEEBE7` 7.9 ·
    `#1F1F1F` on `#F0EEEB` 14.2. Focus ring `#B3261E` ≥ 3:1 on all backgrounds. Not allowed: gold `#E8A33D` as text
    (2.2 on white).
- **Dark mode** (owner's request, 2026-12-13): a button in the top bar offers «فاتح» / «داكن» / «حسب الجهاز»
  (the default: follows the device, and changes with it while the page is open). The choice is kept **per browser**
  (`localStorage`, key `theme`; only the word light or dark, nothing personal) and reaches the browser's other open tabs.
  - **No flash:** a small inline script in `<head>` sets the `dark` class on `<html>` before the first paint; it carries
    the request's CSP nonce (no `unsafe-inline` for scripts). No extra package.
  - **Same identity:** warm dark grays (page `#141312`, cards and sidebar `#1E1C1A`, menus `#252320`, lines
    `#3B3734`), text `#EEEBE7`, secondary text `#B0A9A2`. The **party red `#B3261E` stays** for fills (main buttons,
    active badges, the avatar) with white text. Red **text** (headings, links, the active menu item, outlined
    "delete" buttons, the focus ring) is the light red `#F28B82`, because `#B3261E` on a dark background is only 2.8:1.
    Gold text `#F2BE6B` on `#3A2B12`, green `#81C784` on `#1B3020`, gray `#D3CDC6` on `#2E2B28`. Charts: red
    `#E5534B`, light `#E6E2DD` (for charcoal), gold `#E8A33D`, green `#66BB6A`, gray `#8C8781`, light red `#F0B8B3`:
    every mark ≥ 3:1 on the card, so no outlines.
  - **Contrast (WCAG AA, checked):** `#EEEBE7` on `#141312` 15.6 · on `#1E1C1A` 14.3 · `#B0A9A2` on `#1E1C1A` 7.3 ·
    on `#2A2826` 6.3 · `#F28B82` on `#141312` 7.8 · on `#1E1C1A` 7.1 · on `#3D1A17` 6.5 · white on `#B3261E` 6.5 ·
    `#F2BE6B` on `#3A2B12` 8.1 · `#81C784` on `#1B3020` 7.0 · `#D3CDC6` on `#2E2B28` 8.9 · input borders
    `#77706A` 3.5 on the card. The browser suites measure every text on every page in both themes.
  - **The logo** sits on a white rounded badge in dark mode (it has black parts).
  - **Print is always light:** the dark colours apply on screen only. The print sheets (member form, center and village
    lists, the formation) look like paper on screen too, in either theme (`theme-light`).
- Arabic font: Cairo or IBM Plex Sans Arabic via `next/font` (self-hosted at build time).
- Responsive: desktop, tablet, mobile (sidebar collapses to a drawer).
- Numbers and dates displayed in Arabic format (`Intl` with `ar-EG`).
- Must look like a professional enterprise system.
- **Party logo** (files in `public/brand/`, paths in the `BRAND` constant): `logo.png` (full logo with the party name)
  above the app name in the sidebar header and on the login / change-password pages, placed **directly on the white /
  light background (no card)**; it has black parts, so it must never be put on a dark background (in dark mode it sits on
  a white badge); `icon.png` is the
  browser tab icon;
  `logo.png` also heads the printed member form (§6) and printed lists. `logo-emblem.png` (emblem only) is kept for
  small spaces. The brand files are public (not behind login).

## 4. Roles and Permissions

Four roles. Every check happens **on the server**; the UI only hides what a user can't do.

| Permission | Super Admin مدير النظام | Org Admin مسؤول التنظيم | Data Entry إدخال بيانات | Read Only قراءة فقط |
|---|:-:|:-:|:-:|:-:|
| View dashboard | ✓ | ✓ | ✓ | ✓ |
| Search / view member file | ✓ | ✓ | ✓ | ✓ |
| See phone numbers and email | ✓ | ✓ | ✓ | ✗ |
| See national ID card issue / expiry dates | ✓ | ✓ | ✓ | ✗ |
| Upload / replace national ID card images (add / edit form) | ✓ | ✓ | ✓ | ✗ |
| View (audited) / delete (audited) national ID card images | ✓ | ✓ | ✗ | ✗ |
| See and enter the membership fee (بيانات سداد رسوم العضوية) | ✓ | ✓ | ✗ | ✗ |
| Reveal full national ID (audited) | ✓ | ✓ | ✗ | ✗ |
| Search by full national ID (audited) | ✓ | ✓ | ✓ (max 20 per hour) | ✗ |
| Add / edit members, upload photo | ✓ | ✓ | ✓ | ✗ |
| Deactivate / reactivate member | ✓ | ✓ | ✗ | ✗ |
| Manage activities & attendance | ✓ | ✓ | ✓ (record attendance only) | ✗ |
| View member change log (§6A) | ✓ | ✓ | ✗ | ✗ |
| Record a data correction request (§6B) | ✓ | ✓ | ✓ | ✗ |
| Handle correction requests (`/corrections`) | ✓ | ✓ | ✗ | ✗ |
| Reports | ✓ | ✓ | ✗ | ✗ |
| CSV import (and the formation sheet import, §12A) | ✓ | ✓ | ✗ | ✗ |
| Secretariat formation of a center in scope (§7B) / of the governorate | ✓ / ✓ | ✓ / only with `allCenters` | ✓ / only with `allCenters` | ✓ / only with `allCenters` |
| CSV export | ✓ | only if user's `canExport` flag is on | ✗ | ✗ |
| Manage centers, villages, positions, secretariats and their roles | ✓ | ✗ | ✗ | ✗ |
| Manage user accounts | ✓ | ✗ | ✗ | ✗ |
| View full audit log | ✓ | ✗ | ✗ | ✗ |

**Scope (النطاق):** every non–Super Admin user has either `allCenters = true` or a list of assigned centers.
They only see and edit members in those centers. A user with no centers assigned sees nothing (deny by default).
Scope also applies to search, dashboard numbers, reports and exports.
Members **without a party center** (governorate level, shown as «أمانة المحافظة») are visible only to Super Admin and
users with `allCenters = true`, and only those users may create them or move a member there; a scoped user must
choose one of their centers.

A Super Admin can't deactivate or demote their own account (prevents lockout).

## 5. Member File (استمارة العضو) — Data Fields

The add / edit form, the member file page (§6) and the print view follow the party's **official paper membership form
(استمارة عضوية)**, with the party data moved up to section 3 (owner's decision, 2026-12-10). نوع الاستمارة (أول مرة / تجديد)
is at the top, then:

1. البيانات الشخصية — name, phones, email, personal place (محل الإقامة: governorate, center / qism, village text), address, photo
2. البطاقة — national ID, card issue and expiry dates, card images (front وش / back ضهر; never on the print)
3. البيانات الحزبية — governorate (fixed "أسيوط", shown, not editable), party center, party unit, party code, position,
   الأمانة (secretariat, its level and the role in it), join date (and notes)
4. التعليم — occupation status, education level, university / faculty / year / graduation / qualification, higher degrees
5. الحالة الاجتماعية والخدمة العسكرية
6. بيانات العمل — job title, employer, employer address
7. الخبرات السياسية — previous party membership, parliament membership
8. عضوية النقابات — repeatable list
9. الأوسمة والجوائز
10. رسوم العضوية والمرفقات
11. الإقرار — the declaration = the member's consent (below)

| Field | Arabic label | Rules |
|---|---|---|
| Form type | نوع الاستمارة | **Required:** `FIRST_TIME` أول مرة / `RENEWAL` تجديد. Members created before the official form were set to `FIRST_TIME`. |
| Photo | الصورة الشخصية | Optional. JPEG/PNG/WebP, max 3 MB. Resized to 600×600 max, re-encoded to WebP, EXIF stripped. |
| Full name | الاسم رباعي | Required, at least 3 words, Arabic or Latin letters only. |
| National ID | الرقم القومي | Required, 14 digits, valid Egyptian format (see §5.1). Unique. |
| Party code | كود الحزب | **Optional**; unique when filled (many members may have none yet). Typed by staff (never generated). Current format: exactly **6 digits** (e.g. `048213`), stored as **text** so leading zeros are kept; Arabic-Indic digits are converted. The format is not final: the pattern lives in **one constant** (`PARTY_CODE_PATTERN` in `src/lib/constants.ts`) and every check uses it. |
| Phone | رقم الموبايل | Required, Egyptian mobile `01[0125]XXXXXXXX`. |
| WhatsApp / second phone | رقم آخر / واتساب | Optional. |
| **Personal place (محل الإقامة)** | | Where the member lives / comes from. Independent of the party center. |
| Governorate | المحافظة | **Required**, one of Egypt's 27 governorates (list `OriginGovernorate`, §11). New members start with أسيوط preselected. |
| Center / qism | المركز / القسم | **Required**, from the units of the chosen governorate (list `OriginDistrict`): مركز (markaz), قسم (city district) and مدينة (new city), each shown with its type label, ordered by type then name. The last option is «أخرى»: it shows a **required** free-text field «اسم المركز / القسم» (max 100). Exactly one of the two is stored (DB CHECK). The full list, its source and date are in `docs/EGYPT_DISTRICTS.md`. |
| Village | القرية | Optional free text, max 100. **Not** linked to the villages list (that list is the party units). |
| Address | العنوان | Optional, short text. |
| **Party affiliation** | | Shown under البيانات الحزبية. |
| Party governorate | المحافظة | Fixed "أسيوط" (constant `GOVERNORATE_NAME`); shown on the form and print, never stored per member. |
| Party center | المركز | Optional, one of the 13 Asyut centers. **Empty = «أمانة المحافظة»** (governorate level), shown as that text everywhere the center would appear. Only users who see all centers may leave it empty (§4); for scoped users it is required. |
| Party unit | الوحدة الحزبية | Optional, one of the **villages of the chosen party center** (the villages list is the party units list, §11). Default «— بدون وحدة —»; disabled until a center is chosen; a unit without a center is impossible (DB CHECK). Changing the center clears it. |
| Email | البريد الإلكتروني | Optional, valid email format, max 120, stored lower-case. Visible like phones (not to Read Only). |
| ID card issue / expiry date | تاريخ الصدور / تاريخ الانتهاء | Optional dates. Issue date not in the future; **expiry must be after issue** (an expired card may still be recorded). Hidden from Read Only. |
| ID card images | صورة البطاقة — وش / ضهر | Two optional images (front, back), uploaded or replaced in the add / edit form. JPEG/PNG/WebP by **magic bytes**, max 5 MB each, re-encoded to WebP (max 1600 px), EXIF stripped, then **encrypted** (§13). Viewed and deleted only by Super Admin / Org Admin in scope; Data Entry can upload or replace but never view a stored image; Read Only never. **Never printed, never exported, never in CSV.** |
| Marital status | الحالة الاجتماعية | Optional: `SINGLE` أعزب، `MARRIED` متزوج، `DIVORCED` مطلق، `WIDOWED` أرمل. |
| Military service | الخدمة العسكرية | **Males only** (gender from the national ID): `IN_SERVICE` في الخدمة، `COMPLETED` أنهى، `EXEMPT` معافى، `POSTPONED` مؤجل. Optional; hidden and always empty for females (also a DB CHECK). |
| Higher academic degrees | الدرجات العلمية الأعلى | Optional text, max 500. |
| Employer address | عنوان جهة العمل | Optional, max 200. Shown with job title / employer (EMPLOYED or RETIRED). |
| Previous party membership | عضوية حزب سابق | Yes/no. On "yes": party name (**required**), join date, organizational position (الموقع التنظيمي), membership end date (not before the join date). On "no" all four are empty (DB CHECK). |
| Parliament membership (past or current) | عضوية البرلمان | Yes/no. On "yes": electoral district (الدائرة الانتخابية, **required**), legislative term (الفصل التشريعي). On "no" both are empty. |
| Syndicate memberships | عضوية النقابات | Repeatable list (0–10 rows) of {institution name (required in a row), membership number (optional)}; table `MemberSyndicate`. Empty rows are ignored. |
| Awards | أوسمة أو جوائز | Yes/no. On "yes": granting body (**required**), date (not in the future). One award per member (the paper form has one). On "no" both are empty. |
| Membership fee | بيانات سداد رسوم العضوية | Amount (EGP, 0–100,000, up to 2 decimals), payment date, receipt number. **Super Admin / Org Admin only** — to see and to enter; a Data Entry save leaves the stored fee untouched. |
| Attachments | المرفقات | Three yes/no boxes "received on paper": receipt copy, national ID / passport copy, council or syndicate card copy. The national ID box is ticked automatically (and stays ticked) while both card sides are stored; deleting an image does not untick it. No other document files are uploaded. |
| Party position | المنصب الحزبي | Required, from the positions list (e.g. عضو، أمين قرية، أمين مركز...). Titles that repeat a secretariat (أمين شباب، عضو أمانة…) are not positions: they are the secretariat and its role (below). |
| Secretariat | الأمانة | Optional, one of the **45 specialized secretariats (الأمانات النوعية)**, list `Committee` (§11; the party's list and order are in `prisma/data/party-lists.ts`). Every secretariat exists at the governorate **and** at every center, so it is stored once; one may have a different name at center level (`centerLevelName`: «أمانة المحافظة» at the governorate is «أمانة المركز» at a center). **One secretariat per member.** |
| Secretariat level | مستوى الأمانة | **Required with a secretariat:** «المحافظة» (stored as NULL `committeeCenterId`) or **any** of the 13 centers, not only the member's own party center. **Information only:** scope (§4) still comes from the member's own party center; a scoped user may choose any center here. Shown as «أمانة الشباب — ديروط», «أمانة الشباب — المحافظة», «أمانة المحافظة», «أمانة المركز — ديروط». |
| Role in the secretariat | الدور في الأمانة | **Required with a secretariat**, from the roles list (`CommitteeRole`, editable in settings; starting roles in this order: أمين أمانة، أمين مساعد، عضو هيئة مكتب، عضو, inserted by the migration). Without a secretariat the level and the role are empty (DB CHECK). |
| Occupation status | الحالة المهنية | Required: `EMPLOYED` يعمل، `STUDENT` طالب، `GRADUATE` خريج، `NOT_WORKING` لا يعمل، `RETIRED` على المعاش. |
| Job title / employer | الوظيفة / جهة العمل | Shown and required when EMPLOYED or RETIRED. |
| University / faculty | الجامعة / الكلية | Shown when STUDENT or GRADUATE. |
| Academic year | الفرقة الدراسية | Shown and required when STUDENT. |
| Graduation year + qualification | سنة التخرج / المؤهل | Shown when GRADUATE (and optional for EMPLOYED). |
| Education level | المؤهل الدراسي | Optional: بدون، متوسط، فوق متوسط، عالي، دراسات عليا. |
| Join date | تاريخ الانضمام للحزب | Required, not in the future. |
| Membership status | حالة العضوية | `ACTIVE` نشط / `INACTIVE` غير نشط. Default ACTIVE. |
| Notes | ملاحظات | Optional, max 500 chars. Visible to Data Entry and above only. |
| Consent = the declaration | الإقرار / موافقة العضو على تسجيل بياناته | `consentDate` (date the member consented, not in the future and not before the member's birth), `consentMethod` (`PAPER_FORM` = the member signed the إقرار on the official paper form / `OTHER` أخرى), `consentRecordedById` (the staff user who recorded it, set by the server). The three are all set or all empty. **Required when creating a new member.** May be empty for existing members brought in by CSV import; their file then shows a "الموافقة غير مسجلة" (consent missing) badge until staff record it through edit. Once recorded, consent can't be removed through edit. |

**Derived automatically from the national ID (not typed):** birth date, age, gender.

### 5.1 Egyptian national ID validation

14 digits: `C YYMMDD GG SSSS X`
- `C` century: `2` = 1900s, `3` = 2000s.
- `YYMMDD` must be a real date, not in the future; member must be at least 18 at join date.
- `GG` governorate code: must be a valid Egyptian governorate code (members born outside Asyut are allowed).
- 13th digit (the 4th digit of `SSSS`): odd = male, even = female.
- Accept Arabic-Indic digits (٠-٩) and convert them.

### 5.2 Duplicate prevention

- Same national ID or same party code → **hard block** with a link to the existing member (if in the user's scope; otherwise just "already registered").
- The block tells that a number is registered, so it is audited (without the number), and Data Entry may check at most 20 different
  national IDs per hour in the form **without adding a new member** (numbers that end in a new member don't count); over the limit the form refuses new numbers until
  the hour has passed.
- Same normalized name in the same center → **warning**; the user must tick a confirmation to continue.

### 5.3 Two people editing

- Two people edit the same member: the second save is **refused** with «تم تعديل هذا العضو بواسطة مستخدم آخر بعد فتحك للصفحة. افتح الصفحة من
  جديد.»; what they typed stays in the form. Changes outside the form (photo, card images, status) don't block it.

## 6. Member File Page (`/members/[id]`)

When a member is opened from search, show one page that looks like an official form:

1. **Header card:** photo (or initials placeholder), full name, party code (or "—"), position, party center (or «أمانة المحافظة») and unit, status badge,
   buttons: تعديل، طباعة الاستمارة، إيقاف/تفعيل العضوية (by permission).
2. **The official form sections, in the §5 order:** البيانات الشخصية (birth date, age, gender, phones, email, personal
   governorate, center / qism (or the «أخرى» text), village, address) → البطاقة (national ID masked `2980*******123` + "إظهار" button for allowed roles, every reveal
   audited; card issue / expiry dates with an "منتهية" badge when expired; "صورة البطاقة: وش ✓ / ضهر ✓" — not shown to Read Only —
   with a "عرض" button for allowed roles, which opens the images and offers delete) → البيانات الحزبية
   (governorate أسيوط, party center or «أمانة المحافظة», party unit, party code, position, الأمانة (secretariat with its level) and
   the role in it, join date,
   membership duration, status, notes) → التعليم → الحالة الاجتماعية والخدمة العسكرية →
   بيانات العمل → الخبرات السياسية → عضوية النقابات → الأوسمة والجوائز → رسوم العضوية والمرفقات → الإقرار.
   The header card also shows the form type (أول مرة / تجديد). Fields a role may not see (§4) are left out.
5. **الفعاليات والمؤتمرات:** summary chips (total activities, conferences, events, last attendance date),
   then a table/timeline sorted newest first: date, title, type, place, role (حضور، متحدث، منظم).
   Filter by type and year.
6. **سجل التعديلات (Super Admin / Org Admin):** who created the record and when, then the member change log (§6A):
   newest first — date, user, field label, old → new value for non-sensitive fields, or "تم التعديل" only for sensitive fields.
7. **تاريخ النقل بين المراكز:** timeline of party center / unit moves (§6A; an empty center reads «أمانة المحافظة»), newest first: date, from → to, who moved, reason.
   Visible to everyone who can open the file; the reason text is hidden from Read Only (like notes).
8. **طلبات تصحيح البيانات:** list of this member's correction requests (§6B) with status, and a "تسجيل طلب تصحيح" button
   for Data Entry and above. The description and the handling note are hidden from Read Only (like notes): they are free text
   that can hold a phone number or a national ID.

The header card also shows a "الموافقة غير مسجلة" badge when consent is missing, and a "طلب تصحيح مفتوح" badge when
the member has an OPEN correction request.

## 6A. Member History (center moves and change log)

Two member-level history tables, written by the server **in the same transaction** as the change itself. They are never
edited or deleted from the app.

**Party center / unit moves — `MemberCenterHistory`:** one row every time a member's party center or party unit changes
(including a unit-only change inside the same center, where from-center = to-center). Fields: member, from center,
to center (either may be empty = «أمانة المحافظة»), from unit, to unit (units optional), moved at, moved by, reason.
A **reason is required** when the center changes (max 300 chars) and optional for a unit-only change. The personal
place (محل الإقامة) is not a move; its changes go to the change log only. Not written when the member is first created.
A user can only move a member **into** a center in their own scope (and only from one, since they must be able to open the member).

**Change log — `MemberChangeLog`:** one row per changed field on every edit, status change, photo change and consent
recording (not on creation or import). Fields: member, changed by, changed at, field, old value, new value.

| Field group | Old / new values stored? |
|---|---|
| **Non-sensitive:** party code, position, secretariat, secretariat level (center name or «المحافظة»), role in the secretariat, status, party center (empty → «أمانة المحافظة»), personal governorate, personal center / qism (listed value), occupation status, job title, employer, university, faculty, academic year, graduation year, qualification, education level, join date, consent (date + method), form type, party unit, marital status, military service, the political-background yes/no flags (previous party, parliament, awards), syndicate institution names, fee amount and payment date | **Yes** — readable text at the time of the change (e.g. the position *name*, so a later rename of the position does not rewrite history; enums as their code, shown in Arabic) |
| **Sensitive:** full name, national ID, phone, second phone, address, personal village text, the «أخرى» center / qism text, photo, notes (and birth date / gender, which change only with the national ID), email, ID card issue / expiry dates, ID card images, employer address, higher degrees, syndicate membership numbers, the details behind the political-background flags (party name, dates, position, district, term, award body / date), fee receipt number, attachment boxes | **No** — `oldValue` and `newValue` stay empty; the row only records that the field changed |

The list of fields that may store values is **one constant** in the code (an allow-list); any field not in it is treated
as sensitive. Shown on the member file to Super Admin and Org Admin only (§6 item 6).
This is the only place outside the `Member` row where member values are stored; `AuditLog` still stores field names only (§13).

## 6B. Data Correction Requests (طلبات تصحيح البيانات)

A member may ask the party to correct their data (a right under Law 151/2020). Staff record the request; admins handle it.
- **Record:** Data Entry, Org Admin, Super Admin — from the member file ("تسجيل طلب تصحيح"): description (required,
  max 1,000 chars). Request date = now; status starts `OPEN`; the recording user is saved.
- **Handle:** Org Admin and Super Admin — page `/corrections`: table of requests in the user's scope (member party code + name
  linking to the file, request date, short description, status, handled by / at), filter by status (default OPEN) and center,
  newest first, paginated. Actions: mark `DONE` or `REJECTED`, with an optional note (max 500 chars). The data correction
  itself is made through the normal member edit form (so it goes into the change log).
- A handled request can't be reopened or edited; a new request can be recorded instead.
- Audited: request created, request handled (status only — never the description text).
- The sidebar item "طلبات التصحيح" shows the number of OPEN requests in scope.

**Print view:** `/members/[id]/print` — looks like the official paper form, **A4, at most 2 pages**: header with the party
logo (`logo.png`), party name ("المنظمة السياسية", constant `PARTY_NAME`), "أمانة محافظة أسيوط", the title
"إستمارة عضوية" with أول مرة / تجديد boxes, and a 4×6 cm photo box; then the §5 sections in order (empty values print as
dotted lines to fill by hand; fields the user may not see print empty; the personal section prints the member's own
governorate, center / qism and village, the party section prints المحافظة أسيوط, the party center or «أمانة المحافظة»,
the party unit and the party code — a dotted line when there is none); the party's official إقرار text with the member's
name (constant `DECLARATION_TEXT`) and الاسم / التوقيع / التاريخ lines; and, at the end, the "قرار أمانة العضوية" box as
on the paper form: three columns "قيمة سداد رسوم العضوية" (from the fee amount), "تاريخ السداد" (from the payment date) —
both left blank for users who may not see the fee — and "توقيع محصل الاشتراك أو إرفاق إيصال السداد" (blank line), followed
by the "المرفقات" list with ☐/☑ from the attachment fields (so the fee and attachments are not repeated as a separate
section on the print). Optional "طباعة سجل الفعاليات (صفحة إضافية)" (off by default) adds the member's activities table on
a separate extra page (page break before it); without it the form stays within 2 pages. Uses the browser's print / "Save as PDF". The national ID is printed masked unless the user has
reveal permission and ticks "طباعة الرقم القومي كاملاً" (audited). The ID card **images are never printed**, with or without that option.

## 7. Search

### Quick search (in the top bar, every page)
One box: type a name, party code, phone or national ID. Arabic-Indic digits are converted first. The server detects the type:
- 14 digits → exact national ID match (not for Read Only; see "Searching by national ID" below);
- 11 digits starting with `01` → phone;
- matches `PARTY_CODE_PATTERN` (currently 6 digits) → exact party code;
- 3–5 digits only → party code prefix match (lets staff find a code while still typing);
- otherwise → name (partial, every word must match).
Results drop-down (max 8) shows photo thumbnail, name, code, center. Enter / click opens the member file.

### Advanced search (`/search`)
Filters combined with AND: name, party code, national ID, phone, party center (including «أمانة المحافظة» for users who see
all centers), party unit, personal governorate and center / qism, position, secretariat, secretariat level («المحافظة» or any
center; the results still hold only members in scope), role in the secretariat,
occupation status, membership status, join-date range, **attended activity** (pick an activity),
**minimum number of attended activities**.
Results: paginated table (25 / 50 / 100), sortable by relevance, name, join date, activity count. "Clear filters" button.
Results appear only after pressing بحث.

### Searching by national ID
The masked number and the birth date leave only about 100 possible numbers, so the search itself must not reveal the full one:
- exact match of the full 14 digits only; Read Only can't search by it in any box, and gets a message;
- Data Entry: at most 20 searches in any 60 minutes per user, then a message (other searches still work);
- every search is audited, for every role, **without the number**. The same number again within a minute (Enter after the quick
  search, refresh) is one search.

### Arabic matching rules
Store `nameNormalized` for every member:
remove diacritics and tatweel, `أ إ آ ٱ → ا`, `ى → ي`, `ة → ه`, `ؤ → و`, `ئ → ي`, Arabic digits → Latin,
collapse spaces, trim. Normalize the query the same way. Strip `% _ \` from user input.
Index `nameNormalized` with a `pg_trgm` GIN index.

Compound names: «عبدالله» also finds «عبد الله» (same for «أبو …»), and they count as **one** name when ranking.

### Order of name results — "الأقرب للبحث"
Used by quick search, and the **default sort** of `/members`, `/search` and the browse lists (with their print and export)
whenever a name is typed. A sort the user picks still wins; without a name each page keeps its own default.
On `nameNormalized`, best first:
1. the full name equals the query;
2. the first name equals the first word — names that start with all the words in that order first, then the other words
   in order further on, then in any order;
3. the first name starts with the query;
4. the query is the 2nd name (father), then the 3rd (grandfather), then the 4th — earlier is better;
   for several words, then: all of them are whole names, in another order;
5. a word starts with the query;
6. the query is inside a word.
Ties: alphabetical by name. Ranked in the database (`src/server/members/relevance.ts`), page by page.

All filtering, sorting and pagination happen in the database, never in the browser.

## 7A. Browse by Center and Village (تصفح الأعضاء حسب المركز والقرية)

A way to see members **without searching for a specific person**, by clicking through the structure.
Page: `/browse` (sidebar item: "المراكز والقرى").

**Level 1 — Centers (`/browse`):** a grid of 13 center cards (only the centers in the user's scope), plus — for Super Admin
and users with `allCenters` only — a card **«أمانة المحافظة»** for members without a party center (members count and
active members; it opens their member list, like Level 2a; it has no villages). *(Built in Phase 7 with the rest of browse.)*
Each card shows: center name, total members, active members, number of villages (= party units).
Each card has two buttons:
- **"أعضاء المركز"** → opens the members of that whole center (Level 2a).
- **"القرى"** → opens the villages of that center (Level 2b).

**Level 2a — Center members (`/browse/[centerId]/members`):** paginated table of all members in the center
(photo thumbnail, name, party code, village, position, status). Click a row → member file.

**Level 2b — Villages of a center (`/browse/[centerId]`):** a grid of village cards, each showing village name and
member count, plus a card "بدون قرية محددة" for members with no village.

**Level 3 — Village members (`/browse/[centerId]/[villageId]`):** paginated table of the members of that village only.
Click a row → member file.

On every level:
- **breadcrumb** at the top: `المراكز › ديروط › قرية ...` — each part is clickable to go back up;
- a small filter bar **inside the current group** (name, position, status, occupation) and sorting — it searches only
  within the center/village being viewed;
- buttons: "طباعة الكشف" (printable list of the current group: code, name, village, position — no national ID / phone)
  and "تصدير" (only for users with export permission, audited);
- counts are calculated in the database and respect the user's scope.

The URLs are real links, so the browser back button works and a page can be bookmarked.

**Tree panel (شجرة المراكز والقرى):** every `/browse` page has a collapsible side panel next to the main area
(on the start side in RTL, i.e. the right, beside the app sidebar):
- a tree **centers ▸ villages** with member counts on every node (centers in the user's scope only; each center's
  villages plus "بدون قرية محددة"); counts come from the database and respect scope;
- clicking a center shows that center's members (Level 2a) in the main area; clicking a village shows that village's
  members (Level 3). This happens **without leaving the page**: the tree stays in place with its expanded/collapsed state,
  only the main area changes, and the URL still updates (same URLs as above), so back button, bookmarks and the
  breadcrumb keep working;
- the node of the current page is highlighted and its center auto-expanded; a small "بحث في الشجرة" box filters nodes by name
  (Arabic-normalized);
- a button collapses the whole panel to give the table full width; the choice is remembered on that browser;
- **on mobile / narrow screens** the panel is hidden and opens as a **drawer** from a "المراكز والقرى" button; picking a node
  closes the drawer.
The existing cards (Level 1, Level 2b) and the breadcrumb stay as they are, in the main area.

**Villages data:** the owner will provide the real village names for each center later.
Until then: seed **synthetic** villages for development (e.g. "قرية تجريبية ١" under each center).
Real villages are added through:
1. `/settings/villages` (add one by one, choose the center), or
2. **villages CSV import** on the same page: columns `center,village` → preview → confirm.
   Duplicate village names inside the same center are rejected. The same village name in two different centers is allowed.
Deleting a village is only allowed when no members are linked to it.

## 7B. Secretariat Formation (تشكيل الأمانة) — Phase 13 (owner's decisions, 2026-12-12)

One page per center, and one for the governorate level, that shows the formation like the party's paper sheet.

- **Pages:** `/browse/[centerId]/formation` (any center in the user's scope) and `/browse/governorate/formation` (**Super Admin
  and users with `allCenters` only**). Reached from a «تشكيل الأمانة» button on each center card in `/browse` and on the
  «أمانة المحافظة» card; breadcrumb `المراكز › ديروط › تشكيل الأمانة`. Title «تشكيل أمانة مركز ديروط» / «تشكيل أمانة المحافظة».
- **Content — the leadership only (owner's rule, 2026-12-12):** members whose **secretariat level** (§5) is that center (or
  «المحافظة» on the governorate page), whatever their own party center, and only in these slots, in the secretariats list order:
  1. **أمانة المحافظة / أمانة المركز** (on a center page it uses its center-level name, `centerLevelName`): its أمين أمانة,
     shown as «أمين المحافظة» / «أمين المركز», then every أمين مساعد, then every عضو هيئة مكتب. Not عضو.
  2. **أمانة التنظيم:** its أمين أمانة only, shown as «أمين التنظيم».
  3. **Each of the 43 specialized secretariats:** its أمين أمانة only, shown as «أمين أمانة الشباب». Not its أمين مساعد, عضو هيئة
     مكتب or عضو.

  Everyone else keeps their secretariat and role in their member file and is found with the search filters (§7: secretariat,
  level, role); the page links to the search with the level filled in. Inside a slot, members by name. A slot with nobody shows
  «لم يُحدد». **A slot for one person** (every أمين أمانة) **that has two or more shows them all with a warning badge**
  («أكثر من شخص لموقع واحد»). The general secretariat, أمانة التنظيم and the three roles are recognized by their names in the
  lists (after Arabic normalization, as in `prisma/data/party-lists.ts`); if one is renamed in the settings, the page says
  which name it misses instead of leaving people out silently.
- **Columns (as the sheet):** الموقع التنظيمي (the slot, written once for its rows), الاسم (link to the member file), الوظيفة
  (job title), الرقم القومي, التلفون, العنوان. **Inactive members are always shown, with the «غير نشط» badge.**
- **Same field rules as the member file (§4, §6):** national ID masked; «إظهار» per row for Super Admin / Org Admin, every
  reveal audited exactly as on the member file; Data Entry sees it masked; Read Only gets neither the national ID nor the phone
  column.
- **Members outside the viewer's scope** who hold one of these slots (their own party center is not in scope; members of أمانة
  المحافظة for users without `allCenters`): a placeholder row under the slot with «عضو من مركز منفلوط — خارج نطاق صلاحيتك» (or «عضو
  من أمانة المحافظة — …»): **no name, no other field, no link**. They are only counted in the database, never read. The slot still
  counts, so it never wrongly reads «لم يُحدد», and a second person in a one-person slot still gets the warning.
- **Print:** A4 landscape, party logo, title and date; a secretariat stays on one page when it fits and a role group (a slot's
  rows) is never split. National IDs print masked unless a user with reveal permission ticks «طباعة الرقم القومي كاملاً» (one audit
  row: level and number of members, never the numbers). Print-only option «إخفاء الأمانات الفارغة» (secretariats with nobody in
  their slots). No export from this page.
- Counted in the database, scope-aware; one query per page; fast at 20,000 members.

## 8. Activities (الفعاليات والمؤتمرات)

- Activity fields: title, type (`CONFERENCE` مؤتمر، `EVENT` فعالية، `MEETING` اجتماع، `TRAINING` تدريب/ورشة،
  `SEMINAR` ندوة، `CAMPAIGN` حملة/قافلة، `OTHER` أخرى), date, center (optional; empty = governorate-wide),
  place, description, created by.
- Activity page `/activities/[id]`: details + attendee list + "إضافة حضور":
  - search and add members one by one, choosing their role (حضور / متحدث / منظم);
  - **bulk add** by pasting party codes (one per line) → preview found / not found → confirm.
- A member can be linked to an activity once (unique pair). Their role can be changed in the attendee list (audited).
- **Attendance can't be recorded for an activity whose date is in the future** (Cairo date; the page says so). Creating future
  activities is allowed; an activity that already has attendance can't be moved to a future date.
- **Delete:** Super / Org Admin, only while the activity has no attendance at all (confirm, audited; the database refuses too).
- **Cancel (ملغاة):** Super / Org Admin. The activity and its attendance stay in history with a badge (list, activity page,
  member file); no new attendance. Can be undone. Both audited. Removing or correcting registered attendance stays possible.
- Activities list `/activities`: filter by type, center, date range; shows attendee counts.

## 9. Dashboard (`/`)

A compact one-screen overview (owner's redesign): no page scroll at 1366×768; a card may scroll inside; cards stack on a phone.
Numbers calculated from the database, respecting the user's scope.
- **Row 1, four cards**, each with an icon, the number, the change against the previous month (↑ green / ↓ red) and a sparkline of
  6 months: إجمالي الأعضاء · الأعضاء النشطين (with % of total) · أعضاء جدد آخر ٣٠ يوم · نسبة اكتمال البيانات.
- **Row 2:** left 2/3 "نمو العضوية" (monthly new members, area) with a 3 / 6 / 12 months toggle; right 1/3 donut "توزيع الأعضاء" with a
  toggle: by center (top 5 + "أخرى") / occupation status / active and inactive; the legend shows count and %.
  Both have a small "عرض كجدول" button.
- **Row 3, three lists of 5 with "عرض الكل":** آخر العمليات (icon, action, actor, time ago, the member's party code only — no personal data;
  others' entries only for Super/Org Admin; the link only for who may open the audit page) · أحدث الفعاليات (title, date, type, attendee
  count, badge for cancelled / upcoming) · البيانات الناقصة (one progress bar per item, each opening `/search` filtered on it).
- **Data completeness:** photo, second phone, party unit, occupation details, consent; a member is complete with all five.
  "Occupation details" are complete when: EMPLOYED / RETIRED → job title; STUDENT → university, faculty and academic year;
  GRADUATE → graduation year or qualification; NOT_WORKING → always complete. `/search` has the filter "بيانات ناقصة"
  (one item, or any).
- **Counting rules:** "new members" go by **join date**, not the day of typing in; the last 30 days include today and are compared
  with the 30 days before. The other cards compare with the same day of the previous month. Past active members come from the
  logged status changes. Completeness can't be worked out backwards, so its counts (per center, no persons) are kept once a day;
  the comparison appears after a month. أمانة المحافظة members (no center) can't have a party unit, so it is not counted as missing.
  Org Admin sees others' operations on members and activities in their scope; logins and user management stay with Super Admin.

## 10. Reports (`/reports`)

Aggregates only (no individual personal data), filterable by date range and center:
members per center, per village / party unit of a chosen center, per position, per secretariat, per role in the secretariats, per occupation status, per gender and age group
(18–25, 26–35, 36–50, 50+), monthly joins, active/inactive, activity attendance (activities per type,
average attendance, top centers by participation). Printable.
The period means the join date for members and the activity date for activities. Age is today's age; 50 belongs to 36–50 and the
last group is "أكبر من ٥٠". Activity numbers cover held activities only (not cancelled, not in the future). Participation = share
of a center's members who attended at least once in the period. A period over 36 months shows joins per year.
**Per secretariat:** members are counted by their **own** party center (scope and the center filter), like every other table.
Columns: at the governorate level, at center level, of which in a center other than the member's own, total; secretariats with
no members in the result are left out, and the members without a secretariat are a line under the table. A user who doesn't see
all centers (or who filters on a center) gets the note that a secretariat of a center may also hold members of other centers,
who are not counted. The role table counts members with a secretariat, per role.

## 11. Administration

- `/settings/centers`: centers of Asyut (seeded, editable). Rename allowed; delete only if no members/villages.
- `/settings/villages` «القرى / الوحدات الحزبية»: villages per party center — **these are the party units** a member can
  be assigned to (§5); plus villages CSV import (see §7A). Name unique per center; delete only when no member uses it.
  (The separate party-units list and its page were removed.)
- `/settings/origins` «محافظات ومراكز الإقامة»: the personal-place lists — Egypt's governorates (display order) and, per
  governorate, its units with a type (مركز / قسم / مدينة), name unique per governorate and type, listed by type then
  name. Add, rename (and change type), delete only when no member uses it. Shipped with the full list in the migration
  (source and date: `docs/EGYPT_DISTRICTS.md`).
- `/settings/positions`: party positions list (with display order).
- `/settings/committees` «الأمانات النوعية»: the secretariats (display order), each with an optional name at center level.
- `/settings/committee-roles` «الأدوار في الأمانات»: the roles inside a secretariat (display order).
- `/users`: create / edit users (role, active, `canExport`, `allCenters`, assigned centers), reset password,
  end all sessions. New users must change their password at first login.
- `/audit`: full audit log with filters (action, user, date). Super Admin only.
- `/corrections`: data correction requests (§6B). Super Admin and Org Admin (scope applies).
- `/account`: change own password.

Seed centers — exactly these 13 (confirmed by the party office; still editable from the admin page):
أسيوط، ديروط، القوصية، منفلوط، أبنوب، الفتح، أبوتيج، الغنايم، ساحل سليم، البداري، صدفا، قسم أول، قسم ثان.

## 12. CSV Import / Export

**Import** (`/import`, Super/Org Admin). Shown to users as **«إضافة أعضاء من ملف»** (owner's decision, 2026-12-13; the URL and code names stay):
1. Download template (`/api/import/template`) with Arabic + English headers.
2. Upload CSV (UTF-8, max 5 MB / 10,000 rows).
3. Server validates every row: required columns, national ID format, phone format, governorate / center-qism / party center /
   party unit / position names exist (center-qism within the row's governorate; «أخرى» text when not listed),
   duplicates inside the file and against the database, user's scope.
4. Preview: counts (valid / errors), table of errors (row number + message), first 20 valid rows.
5. Confirm → insert all valid rows in one transaction, or cancel. Photos and ID card images are not imported.
   Consent columns (`consent_date`, `consent_method`) are optional for import (both or neither); rows without them are
   imported with consent empty (badge on the file), and the preview shows how many rows lack consent.
   `consentRecordedById` = the importing user for rows that have consent.
   **Template columns** (English header used by the parser; the template also shows the Arabic label), in the §5 order:
   `form_type` (first_time / renewal; أول مرة / تجديد accepted) · `full_name` · `phone` · `phone2` · `email` ·
   `origin_governorate` · `origin_district` (listed name, with or without the type word) · `origin_district_other`
   (only when not listed) · `origin_village` · `address` · `national_id` · `id_issue_date` · `id_expiry_date` ·
   `center` (party center; empty = أمانة المحافظة, allowed only for importers who see all centers) ·
   `party_unit` (village name, within the row's center) · `party_code` (optional) · `position` · `committee` (either name) ·
   `committee_level` (المحافظة or any center's name; with a secretariat) · `committee_role` (with a secretariat) · `join_date` ·
   `notes` · `occupation_status` · `education_level` ·
   `university` · `faculty` · `academic_year` · `graduation_year` · `qualification` · `higher_degrees` · `marital_status` ·
   `military_status` (males only) · `job_title` · `employer` · `employer_address` · `previous_party` (yes/no) ·
   `previous_party_name` · `previous_party_join_date` · `previous_party_position` · `previous_party_end_date` ·
   `parliament` (yes/no) · `parliament_district` · `parliament_term` · `syndicates` (one cell:
   `institution:number;institution:number`, number optional) · `awards` (yes/no) · `award_body` · `award_date` ·
   `fee_amount` · `fee_paid_date` · `fee_receipt_number` · `att_receipt_copy` · `att_id_copy` · `att_council_card_copy`
   (yes/no) · `consent_date` · `consent_method`. Dates are `YYYY-MM-DD`. The same rules as the form apply (§5).
   Fee columns are only accepted from Super Admin / Org Admin (both may import).
6. Audit: row count and error count — no row contents and no file name (it could hold a person's name).
7. Details: the template has the two header rows and no example row. Columns are found by name (English or Arabic, any order);
   an unknown, repeated or missing column refuses the whole file. A national ID or party code repeated in the file is an
   error on every copy. Same name in the same center (§5.2), and a field that does not apply to the row's occupation status,
   are warnings the user must accept before confirming. Wrong yes/no, date or list values are errors, never read as empty.
   Confirm saves exactly what the preview showed; if the file or the data changed in between, nothing is saved.
   Import only adds members (status: active); it never updates one. (The formation import below is a separate mode.)

### 12A. Formation sheet import (استيراد تشكيل الأمانة) — Phase 13 (owner's decisions, 2026-12-12)

The party's formation sheet has only: الموقع التنظيمي، الاسم، الوظيفة، الرقم القومي، التلفون، العنوان, with title rows (and logos)
above the header row. It lacks the member form's required fields, so it never creates a member by itself. Super Admin / Org
Admin, on `/import` as a second mode (`/import?mode=formation`, «تشكيل أمانة»).
- **File:** CSV UTF-8 (Excel «Save As → CSV UTF-8»; logos drop out). `.xlsx` is not read: that would need a new package. At most
  500 rows. The header row is found by its six column names, in any order; an unknown, repeated or missing column refuses the
  file (as §12), and so does a value in a column without a name. A row that repeats the header (a sheet over two pages) is
  skipped. The rows above the header are titles. The **level** comes from a title, e.g. «تشكيل أمانة مركز أسيوط» (or «تشكيل أمانة
  ديروط») → that center, «تشكيل أمانة المحافظة» or «تشكيل أمانة محافظة أسيوط» → المحافظة; «تشكيل أمانة أسيوط» could be either
  and is refused. When no title names a level, a title names an unknown center, or two titles name different levels, the file
  is refused. If the lists lack a name the formation needs (§7B), the file is refused too.
- **One row = one slot.** الموقع التنظيمي → secretariat + role:
  «أمين المركز» (or «أمين المحافظة») → أمانة المحافظة / المركز + أمين أمانة · «أمين مساعد» (may repeat) → أمانة المحافظة / المركز + أمين
  مساعد · «عضو هيئة مكتب» (may repeat) → أمانة المحافظة / المركز + عضو هيئة مكتب · «أمين التنظيم» → أمانة التنظيم + أمين أمانة · a
  secretariat's name, e.g. «أمانة الشباب», or the slot as the formation page writes it, «أمين أمانة الشباب» → that secretariat +
  أمين أمانة. These are exactly the formation's slots (§7B), of the file's level («أمين المحافظة» on a center sheet is an error).
  Matched after Arabic normalization, with the **owner's variants (2026-12-12)**: «هيئة مكتب» with or without «ال» («عضو هيئة
  المكتب»), and the feminine forms «أمينة» for «أمين» («أمينة المركز»، «أمينة مساعدة»، «أمينة التنظيم»، «أمينة أمانة المرأة») and
  «عضوة» for «عضو» («عضوة هيئة مكتب»), as whole words. Anything else is an error, never guessed («عضو الهيئة»، «أمين الأمانة»).
  A slot written two ways is still the same slot (twice = the error below). A row with no national ID and no name (or
  «لم يُحدد») is a vacant slot: counted, nothing saved. A name without a national ID is an error.
- **One-person slots (owner's decision, 2026-12-12):** every أمين أمانة («أمين المركز»، «أمين التنظيم»، «أمانة الشباب»…) takes one
  person; أمين مساعد and عضو هيئة مكتب may repeat. **The same one-person slot twice in one file is an error** on every copy. **A
  one-person slot already held at that level** by a member the file does not move is a **warning the user must accept** in the
  preview, naming who holds it now (a holder outside the importer's scope only as «عضو من مركز منفلوط — خارج نطاق صلاحيتك», §7B).
  On confirm the import **never changes the current holder**: both show in the formation with the warning badge, and the admin
  fixes it by hand.
- **A — assign (existing members):** each row is matched by **national ID** to a member in the importer's scope; confirm sets
  only the secretariat, level and role (change log as an edit, §6A; audit with counts only). Name or phone that differ from the
  member's are warnings and are **never** overwritten. Errors: national ID invalid, not registered («غير مسجل»), out of scope,
  the same person in two rows (one secretariat per member), unknown slot, the same one-person slot twice. A member who already
  has another secretariat: warning, the user accepts the change. A member already in that slot: nothing to save («مسجل بالفعل»).
  Preview → confirm, all or nothing, as §12: confirm reads the file again and saves exactly what the preview showed, or nothing
  if the file or a member changed in between. The preview shows the registered name of members in scope, never a phone or a
  national ID.
- **D — prepare the rest:** the «غير مسجل» rows can be downloaded as the standard import template (§12) with the known columns
  filled (full_name, national_id, phone, address, job_title, committee, committee_level, committee_role) and the required ones
  left empty, for the office to complete and import normally. No value is invented. Only «غير مسجل» rows without another error go
  in it (a row with an unknown or repeated slot, or the same person twice, is fixed in the sheet first). The file carries only
  what the importer uploaded; it is made on request and not kept.
- Development and tests use a **fake** sample sheet built from this description (invented names; national IDs with the serial part starting with `99`, §13); a real
  sheet is never put in the repo or shown to Claude. It is `docs/samples/formation-test.csv` (a center sheet for ديروط): three of its
  rows are the members of `docs/samples/import-test.csv` (import that first), four are «غير مسجل», two are vacant, and the rest are
  errors on purpose.

**Export** (`/api/members/export`, GET with the same filters as advanced search):
requires export permission; only members in scope; UTF-8 with BOM; formula-injection protection
(prefix `'` to cells starting with `= + - @`). Default columns: party code, name, party center, party unit, personal governorate, position,
status, join date. Phone and national ID columns only if the user ticks them **and** is Super Admin.
ID card images (and their file names) are never exported, for any role.
Every export is audited with filters, row count and the sensitive columns included.
Above 50,000 rows the export is refused (never a cut file).

## 13. Security and Privacy (mandatory)

Party membership data reveals political affiliation, and the system also stores national IDs, photos and
national ID card images.
Treat everything as highly sensitive personal data.

- Passwords: bcrypt (cost 12). Min 10 chars with letters and digits (0-9; the form says so).
- Sessions: 32-byte random token in an `httpOnly`, `SameSite=Strict`, `Secure` (in production) cookie;
  only the SHA-256 hash is stored in the DB; 8-hour expiry; logout deletes the session.
- Login: generic error message; lock the account for 15 minutes after 5 failed attempts.
- **National ID encrypted at rest:** AES-256-GCM with a key from `.env` (`NATIONAL_ID_KEY`);
  plus `nationalIdHash` = HMAC-SHA256 (separate key) for uniqueness and exact search; plus `nationalIdLast4` for display.
- **Photos:** stored outside `public/` (e.g. `storage/photos/<random-uuid>.webp`), served only through
  an authenticated route that checks scope; never a public URL. `Cache-Control: private, no-store`.
- **National ID card images** (the most sensitive files in the system):
  - encrypted at rest with AES-256-GCM and **their own key** `ID_CARD_IMAGE_KEY` (`npm run keys`; must differ from the national
    ID keys); random file names in `ID_CARD_DIR` (default `storage/id-cards`), outside `public/`. The file name is authenticated
    too, so a file put in another one's place does not open. A decrypted image is never written to disk;
  - leave the server only through `/api/id-cards/[memberId]/front|back`: Super Admin / Org Admin, member in scope,
    `Cache-Control: private, no-store`. **Every view is audited** before the image is sent (member, side — no image data);
  - replaced or deleted files are overwritten and then removed. On an SSD the drive may keep old blocks for a while;
    what could remain is ciphertext. Copies inside older backups disappear with the 30-day retention (§13A);
  - never in the print view, exports, CSV, change log or audit details;
  - they are collected only when the office needs them (both sides optional). The legal review below must confirm that the
    member's written consent covers keeping a copy of the card.
- Server-side authorization on every page, server action and API route.
- Zod validation on every input; Prisma only (raw SQL only with `Prisma.sql` parameters).
- Security headers: CSP (`'self'` only), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`.
- Audit log for: login/logout/failed login, member create/update/status change, photo change, national-ID reveal and search,
  ID card image view / delete, print with full ID, activity create/update/cancel/delete, attendance add/remove/role change, import, export, user/permission changes,
  settings changes, correction request created/handled. Audit entries store **field names changed, never values**.
  (The member change log in §6A is separate and stores values only for the non-sensitive allow-list.)
- No personal data in console logs or error messages. Prisma query logging off.
- No external services: no analytics, no CDNs at runtime, no AI APIs, no third-party uploads.
- `.env` never committed; `.env.example` with placeholders only.
- Backups: see §13A.
- Development and testing use **synthetic data only**. Synthetic national IDs must be format-valid but clearly fake
  (e.g. serial part starting with `99`). No real photos in seed data (generated initials avatars or none).
- Do not deploy anywhere. Real data only after the party approves and reviews legal requirements
  (Egypt's Personal Data Protection Law No. 151 of 2020 treats political opinions as sensitive data — the membership form
  should include the member's written consent).

## 13A. Backups (built in Phase 11)

- **Daily, automatic:** `scripts/backup.ps1`, run by **Windows Task Scheduler** once a day (default 02:00, and at next
  start-up if the PC was off). A script `scripts/install-backup-task.ps1` registers the task.
- **Contents:** `pg_dump` custom format of `members_db` + a copy of the photos folder + a copy of the **ID card images
  folder (`ID_CARD_DIR`), copied as the encrypted files they are — never decrypted for the backup** — packed into one file
  `members-backup-YYYY-MM-DD_HHmm.<ext>`.
- **Encrypted:** AES-256 with a password read from `.env` (`BACKUP_PASSWORD`, at least 20 characters). The password is never
  written into the backup file, its folder or the external drive. Unencrypted temporary files are deleted when the script
  ends, even after an error.
- **Copies:** written to `BACKUP_DIR` on the PC and copied to an **external drive** (`BACKUP_EXTERNAL_DIR`). If the drive
  isn't connected the local backup is still made, and the failure is written to the backup log and shown as a warning
  on the Super Admin dashboard ("آخر نسخة احتياطية على القرص الخارجي: ...").
- **Retention:** keep the last **30 days** in both places; older backup files are deleted by the script (only files
  matching the backup name pattern).
- **Log:** `backups/backup-log.txt` (date, result, size, no data). The dashboard reads the last line for the warning above.
- **Monthly restore test (documented):** `npm run restore:test` (`scripts/restore.ps1`) restores a chosen backup into the
  pre-made test database `<name>_restore_test` (`<name>` = the database of `DATABASE_URL`; made by `scripts/db/create-db.sql`,
  owned by `members_app`, which may not create databases in production; any other target is refused) and a temporary photos folder, then prints row counts (members, activities, attendance, users)
  and decrypts 5 random national IDs **and at least one restored ID card image** (in memory, checking it is a valid image;
  nothing is shown or written) to prove the keys work. It also opens the **key check** (§14 `KeyCheck`), which proves all three
  keys even on a system with no members yet. If members have images but none decrypts, or a file named in the
  database is missing from the backup, the test fails. The test database is emptied before and after (never created or dropped by the script; `-Keep` keeps the data) and the temporary files are deleted.
  A real restore (`-Real`) is refused unless the database and the image folders are empty. `docs/RESTORE_TEST.md` holds the step-by-step checklist and
  a table where the owner records each monthly test (date, backup used, result, who).
- **Keys are not in the backup:** a restore needs the same `NATIONAL_ID_KEY` / `NATIONAL_ID_HMAC_KEY` / `ID_CARD_IMAGE_KEY` (kept offline,
  separately). The README says this in both languages.

## 14. Database (Prisma models — outline)

- `User` (username unique, fullName, passwordHash, role, isActive, canExport, allCenters, mustChangePassword,
  failedLoginCount, lockedUntil, lastLoginAt, timestamps) + `UserCenter` (userId, centerId) for scope.
- `Session` (tokenHash unique, userId, expiresAt).
- `Center` (name unique, sortOrder) → `Village` (name, nameNormalized, centerId; unique per center) — villages are the party units.
- `OriginGovernorate` (code? unique, name, nameNormalized unique, sortOrder) → `OriginDistrict` (governorateId, code?,
  type MARKAZ/QISM/CITY, name, nameNormalized; unique per governorate + type + name). Reference lists for the personal place.
- `PartyPosition` (name unique, sortOrder), `Committee` = secretariat (name unique, centerLevelName?, sortOrder),
  `CommitteeRole` (name unique, sortOrder).
- `Member`: partyCode? (unique when set), fullName, nameNormalized, nationalIdEncrypted, nationalIdHash unique, nationalIdLast4,
  birthDate, gender, phone, phone2, originGovernorateId, originDistrictId? (composite FK: must belong to the governorate),
  originDistrictOther? (exactly one of the two — CHECK), originVillage?, address?, centerId? (null = أمانة المحافظة),
  partyUnitId? → Village (needs a center — CHECK), positionId, committeeId?, committeeCenterId? → Center (NULL = governorate
  level), committeeRoleId? (none of the three, or secretariat + role — CHECK), occupationStatus,
  jobTitle?, employer?, university?, faculty?, academicYear?, graduationYear?, qualification?, educationLevel?,
  joinDate (date), status, photoPath?, notes?, consentDate?, consentMethod? (PAPER_FORM/OTHER), consentRecordedById?,
  official form: formType (FIRST_TIME/RENEWAL), email?, idIssueDate?, idExpiryDate?, idCardFrontPath?, idCardBackPath? (names of encrypted files), maritalStatus?,
  militaryStatus?, higherDegrees?, employerAddress?, hasPreviousParty + prevPartyName? / prevPartyJoinDate? /
  prevPartyPosition? / prevPartyEndDate?, wasParliamentMember + parliamentDistrict? / parliamentTerm?, hasAwards +
  awardBody? / awardDate?, feeAmount? (Decimal 10,2) / feePaidDate? / feeReceiptNumber?, attReceiptCopy, attIdCopy,
  attCouncilCardCopy; createdById?, updatedById?, timestamps. CHECK constraints: expiry > issue, military only for
  males, each "no" flag keeps its fields NULL, previous-party end ≥ join, fee ≥ 0.
- `MemberSyndicate`: memberId, institutionName, membershipNumber?, timestamps (0..n per member).
- `MemberCenterHistory`: memberId, fromCenterId?, toCenterId? (null = أمانة المحافظة), fromPartyUnitId?, toPartyUnitId?, movedAt, movedById, reason?, timestamps.
- `MemberChangeLog`: memberId, changedById, changedAt, field, oldValue?, newValue? (values only for the §6A allow-list), timestamps.
- `DataCorrectionRequest`: memberId, requestedAt, requestedById, description, status (OPEN/DONE/REJECTED),
  handledById?, handledAt?, handlingNote?, timestamps.
- `Activity`: title, type, date, centerId?, place?, description?, cancelledAt?, createdById, timestamps.
- `MemberActivity`: memberId, activityId, participationRole (ATTENDEE/SPEAKER/ORGANIZER), addedById, createdAt;
  `@@unique([memberId, activityId])`.
- `AuditLog`: actorId?, action, entityType, entityId?, summary (Arabic, no PII), details JSON (non-sensitive), createdAt.
- `KeyCheck`: name (one of the three key names), value = a known text encrypted (or HMAC-hashed) with that key, **never the
  key**. Written once at setup; the app refuses to start when the keys in `.env` don't open it (Phase 12 B).

Indexes: GIN trigram on `nameNormalized` and `partyCode`; B-tree on `phone`, `centerId`, `partyUnitId`, `(originGovernorateId, originDistrictId)`, `positionId`,
`(committeeId, committeeCenterId)`, `committeeCenterId`, `committeeRoleId`,
`status`, `joinDate`, `occupationStatus`; `MemberActivity(activityId)`, `MemberActivity(memberId)`;
`Activity(date)`, `Activity(type)`; `AuditLog(createdAt)`. Foreign keys with `onDelete: Restrict` for structure tables.
Every table has `createdAt` / `updatedAt`.

## 15. Testing

- Seed: 5,000 synthetic members (random unique 6-digit party codes) across all centers, ~60 activities over 2 years, ~25,000 attendance rows,
  one demo user per role (passwords from `.env`). Official form fields: ~25% renewal forms, ~70% no previous party,
  ~5% parliament, ~20% with 1–2 syndicates, emails only at `example.com`. Party: ~5% without a center (أمانة المحافظة),
  ~5% without a party code, ~85% with a party unit (a village of their center). Personal place: ~85% أسيوط (mostly the
  party center's markaz), ~15% other governorates, ~3% «أخرى» text, ~60% with a village text. The origin lists are not
  seeded: the migration inserts them.
  An existing dev database is filled without a reset by `scripts/seed-form-fields.ts` (only untouched members) and
  `scripts/seed-origin.ts` (varies the personal place of members still at the migration default; never changes centers).
- ID card images: who may view / delete (role and scope), encryption round trip (wrong key, altered, swapped file refused),
  bad uploads, replace / delete leave no file behind, print / export / page data never contain the image or its file name.
- Official form checks: military service only for males (form, service and DB), political-background fields only on
  "yes", syndicate list rules, ID card expiry after issue, fee hidden from and kept by Data Entry, field visibility per role.
- Unit tests: Arabic normalization, national ID validation (valid, wrong date, wrong century, Arabic digits),
  phone validation, CSV parsing and formula-injection escaping, permission matrix, scope filtering.
- Browse checks: center and village counts equal the number of rows shown; a scoped user only sees their centers' cards
  and never the «أمانة المحافظة» card.
- Origin / party checks: the district must belong to the governorate; «أخرى» needs its text and exactly one of the two is
  stored; scoped users can neither see nor create members without a center; empty party codes may repeat, filled ones
  are unique; moves to and from أمانة المحافظة write history; the village and «أخرى» texts are logged as "changed" only.
- Integration checks: search accuracy (Arabic variants like أحمد / احمد), pagination totals, filters, duplicate blocks,
  scope (a Data Entry user for ديروط can't open a member in منفلوط by URL), Read Only can't see phones or call write actions,
  photo route rejects users out of scope, import preview errors, export permission.
- History checks: editing a sensitive field (name, phone, national ID…) writes a change-log row with **empty** old/new values;
  editing a non-sensitive field stores both values; a center change without a reason is rejected and with a reason writes
  one `MemberCenterHistory` row; Data Entry can't see the change log or handle correction requests.
- Dashboard completeness: each % matches a direct SQL count of the same condition.
- Backup: run backup → restore into `<name>_restore_test` → row counts match, national IDs decrypt, the key check matches.
- Performance: member search and the member file page respond in under 300 ms locally with 5,000 members.
- Responsive check of dashboard, search, member file and print view.

## 16. Deliverables

Working source code, Prisma schema + migrations, `.env.example`, seed script, tests, `README.md` (Arabic + English):
Windows setup, PostgreSQL setup, running locally, backup and restore, a list of implemented features
and a list of known limitations.
