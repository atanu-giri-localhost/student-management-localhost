# Student Management System (SMS)
### Shri Ramkrishna Bhaban — Coaching Institute & Mess Fee Management System

[![Version](https://img.shields.io/badge/PRD_Version-1.2-blue.svg)](./Student_Management_System_Phase_0_Architecture_Pack/phase0/docs/PRD_v1.2.md)
[![Architecture](https://img.shields.io/badge/Architecture-Modular_Monolith-emerald.svg)](./docs/ARCHITECTURE.md)
[![Runtime](https://img.shields.io/badge/Runtime-Cloudflare_Workers-orange.svg)](./docs/ARCHITECTURE.md)
[![Database](https://img.shields.io/badge/Database-Cloudflare_D1_(8×_SQLite_·_57_Tables)-indigo.svg)](./docs/DATABASE_SCHEMA.md)
[![Migrations](https://img.shields.io/badge/Migrations-Wrangler_D1_SQL_(30)-yellow.svg)](./docs/CONFIGURATION_AND_ENV.md)
[![Storage](https://img.shields.io/badge/Storage-Cloudflare_R2-blue.svg)](./docs/CONFIGURATION_AND_ENV.md)
[![Tests](https://img.shields.io/badge/Vitest-46_Suites_·_371_Tests-15803d.svg)](./tests/)

**Live Production URL:** https://student-management-system.manasmaitymess.workers.dev

---

## Project Overview

The **Student Management System (SMS)** centralizes academic, administrative, communication, and fee operations for **Shri Ramkrishna Bhaban** (one coaching institution with mess fee charging). Mess is managed strictly as a fee component; hostel rooming, meal attendance, and kitchen inventory operations are excluded from the initial MVP.

### Public Landing & Admission Enquiry
- Responsive landing page (`/`) styled with the Bhavan Navy (`#0f2547`), Gold (`#e0a31c`), and Cream (`#fbf6ec`) design system.
- Inline **Admission Enquiry Form** backed by **WhatsApp OTP verification** (`POST /api/v1/public/admission-queries/otp/request` & `POST /api/v1/public/admission-queries`):
  - `60s` resend cooldown · `3/hour` per mobile · `5/hour` per IP · `5` wrong-OTP attempts · `5 min` expiry · `1/hour` successful enquiry per mobile.
  - Expired OTP challenges are pruned on the Worker's `*/5 * * * *` cron schedule.

### Role-Based Portals & Mobile-First Shell

Every portal runs under server-side RBAC, **portal-selected role login** (`active_role` persisted on `sessions`), **explicit multi-role portal switching** (`POST /api/v1/auth/session/portal`), and **SSR session seeding** (`SessionSeedProvider` in `src/app/{admin,teacher,parent,student}/layout.jsx`, `force-dynamic`, `private, no-cache, no-store`). Desktop uses a sticky sidebar with collapsible sub-navigation and smart link prefetching; mobile uses a Top-5 bottom bar plus a non-overlapping secondary drawer.

* **Super Admin & Coaching Admin (`/admin/*`):**
  * `/admin/dashboard` — Institutional KPIs and operational overview
  * `/admin/students` — Admissions, session upgrades (`/admin/students/upgrade`), profiles, search/filters, and R2 document attachments *(CSV export lives in `/admin/reports?tab=students`)*
  * `/admin/parents` — Parent profiles and verified parent–student linking
  * `/admin/teachers` — Faculty directory and session-scoped assignments
  * `/admin/academics` — **Class-First Academic Workspace**:
    * Smart default landing tab (`Classes` when an active academic year exists; `Academic Years` otherwise)
    * **Academic Years** (`?tab=sessions`) with active-year highlight banner and April–March auto-dates
    * **Classes** (`?tab=classes`) showing subject counts, gold `Class Teacher` badges, and **1-step class creation** (auto-inferred order, multi-section preview, optional starter preset subjects or copy-from-class)
    * **Class Subjects & Teachers** (`?tab=curriculum`) master-detail workspace with **Regular Teacher** / **Class Teacher** role selection, `+ Add Subjects` modal (preset chips, searchable checklist, name-only custom subject with auto-generated code), and `Manage Subjects` catalog modal for creating/renaming subjects
  * `/admin/attendance` & `/admin/teacher-attendance` — Dual student registers (daily & period), summaries, audit corrections, and faculty attendance
  * `/admin/examinations` — Exam cycles, class-scoped exams (admins & assigned `CLASS_TEACHER`), schedules, marks entry, report cards, grading scales, and daily performance
  * `/admin/school-results` — External school result records (admin write; read-scoped for students, verified parents, and assigned teachers)
  * `/admin/timetable` — **Mon–Sun (7-day), P1–P10+ Weekly Matrix** with empty-cell `+ Add` workflow, conflict/room-overlap warnings, editable **Day / Period / Start–End Time / Room** modal, Rooms Catalog, and Academic Calendar
  * `/admin/finance` — Monthly bills, integer-paise payments, unallocated advances, discounts/fines, `SUPER_ADMIN` reversals, fee rates, printable receipts, **R2 invoice attachments** (lazy-mounted `Files` tab inside the redesigned `InvoiceDetailDialog`), and teacher salary payouts
  * `/admin/notices` — Role-targeted announcements with pin, draft/publish/archive, and expiry controls
  * `/admin/reports` — Operational reports across Students, Attendance, Examinations, Fee Collection, and Fee Outstanding with formula-safe CSV exports
  * `/admin/users` — `SUPER_ADMIN`-only user & admin management (`COACHING_ADMIN` cannot access)
  * `/admin/admission-queries` — `SUPER_ADMIN`-only OTP-verified enquiry inbox with status workflow, notes, Call/WhatsApp links, and convert-to-admission handoff
* **Teacher (`/teacher/*`):** Dashboard, assigned classes (`REGULAR_TEACHER` vs `CLASS_TEACHER`), attendance marking, daily performance, class-teacher exam control, school results (assigned classes), timetable (`Mon–Sun`), notices, and own salary payouts (`/teacher/payments`, paginated at 25 rows/page).
* **Student (`/student/*`):** Read-only portal for dashboard, profile, attendance, daily performance, exam results, school results, timetable (`Mon–Sun`), and notices. **(Student fee data is strictly blocked — `403 Forbidden` on finance routes.)**
* **Parent (`/parent/*`):** Read-only portal with multi-child switcher for child profile, attendance, daily performance, exam results, school results, timetable (`Mon–Sun`), notices, and itemized fee status with printable receipts.

---

## Approved Technology Stack

* **Framework:** Next.js App Router (Full-Stack Modular Monolith)
* **Language:** **JavaScript / JSX (`.js`, `.jsx`)** only (Zod runtime validation + JSDoc contracts)
* **Node.js:** `>= 22` LTS
* **Edge Runtime:** Cloudflare Workers via **vinext** (`^1.4.6`)
* **Database:** **8× Cloudflare D1 (SQLite)** domain databases (**57 tables** total) — `DB_IDENTITY`, `DB_STUDENTS`, `DB_ACADEMICS`, `DB_ATTENDANCE`, `DB_PERFORMANCE`, `DB_FINANCE`, `DB_TIMETABLE`, `DB_AUDIT` — accessed directly via request-scoped bindings (`db.prepare(...).bind(...)` and atomic `db.batch([...])`, **zero ORM**)
* **Migrations:** Native Wrangler SQL migrations (**30 files** under `migrations/<domain>/*.sql`):

| Domain Database | Migration Files |
| :--- | ---: |
| `sms-d1-identity` (`migrations/identity`) | 8 |
| `sms-d1-students` (`migrations/students`) | 5 |
| `sms-d1-finance` (`migrations/finance`) | 5 |
| `sms-d1-attendance` (`migrations/attendance`) | 3 |
| `sms-d1-performance` (`migrations/performance`) | 3 |
| `sms-d1-academics` (`migrations/academics`) | 2 |
| `sms-d1-timetable` (`migrations/timetable`) | 2 |
| `sms-d1-audit` (`migrations/audit`) | 2 |

* **Object Storage:** Cloudflare R2 (`env.STORAGE`, bucket `sms-coaching-uploads`) with metadata in `DB_STUDENTS.file_objects` and ETag / `304 Not Modified` caching after RBAC
* **Finance Math:** Integer paise (`amount_paise INTEGER`) only — floating-point money math is forbidden
* **Auth & OTP:** WhatsApp OTP abstraction (`OGENSYNC`, `META`, `TWILIO`, or `MOCK`) + student class/roll/password setup & recovery; `HttpOnly`, `SameSite=Lax`, `Secure` (prod) session cookies
* **Styling & Fonts:** Tailwind CSS v4 with Shri Ramkrishna Bhaban tokens (`--navy`, `--gold`, `--cream`, `--line`, `--fk-*`), `Crimson Pro` (`600/700` normal) + `Source Sans 3` (`400/600/700`)

---

## UI, Performance & Reliability Highlights

* **Portaled accessible dialogs:** `<Dialog>` portals into `document.body` (inline during SSR) with full-viewport backdrop (`bg-navy/55 backdrop-blur-[2px]`), `max-h-[90dvh]`, and scroll containment (`overscroll-contain`), paired with `backwards` fill-mode animations so `position: fixed` overlays are never clipped.
* **Consistent tables & pagination:** Sticky **`Sl No` column 1** across admin/report/finance/enquiry/notice/academics/teacher-payout tables; **`MAX_TABLE_PAGE_SIZE = 25`** enforced in `usePaginatedList`.
* **Smooth transitions & loading:** Subtle compositor-only entrance transitions, progressive View Transitions on tabs, shimmer skeletons (`forced-colors` safe), quiet empty states, stale-while-revalidate tables (gold top refresh bar without flickering), `.sms-cv-row` (`content-visibility: auto`) on long mobile lists, and a floating toaster (`ToastProvider`) with automatic redirect to `/` on session expiry/sign-out (synced across tabs via `BroadcastChannel`).
* **Code-splitting & SSR seeding:** Heavy tabs/dialogs on Finance, Reports, Attendance, Examinations, and Academics load lazily via `React.lazy` + `<Suspense>`; unused `chart.js` removed; fresh webfonts reduced to `10` `.woff2` files (`246.3 KB`).
* **Worker hardening & resilience:** `applySecurityHeaders` (`nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`, prod `HSTS`, HTML `CSP-Report-Only`), `30s` `caches.default` on aggregate dashboard totals, `private` cache headers on catalog `GET` routes, `15s` request timeout with single jittered `GET` retry (`502`/`503`/`504`), and `60s` client catalog TTL cache (cleared on logout/expiry).

---

## Technical Documentation Suite

| Document | Purpose |
| :--- | :--- |
| [docs/DEVELOPMENT_ROADMAP.md](./docs/DEVELOPMENT_ROADMAP.md) | Phase 0–10 execution roadmap, targets, and gates |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Modular monolith layout, Workers bindings, R2, and security layers |
| [docs/DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md) | Logical D1 schema, integer paise, enrollments, dual attendance |
| [docs/SQL_DDL_BLUEPRINT.md](./docs/SQL_DDL_BLUEPRINT.md) | Physical DDL reference, indexes, and synthetic seeds |
| [docs/SECURITY_AND_RBAC_SPEC.md](./docs/SECURITY_AND_RBAC_SPEC.md) | Request pipeline, CSRF, OTP state machine, SQL isolation predicates |
| [docs/API_SPECIFICATION.md](./docs/API_SPECIFICATION.md) | `/api/v1/*` Route Handlers, envelopes, and Zod boundaries |
| [docs/BUSINESS_RULES_AND_LOGIC.md](./docs/BUSINESS_RULES_AND_LOGIC.md) | RBAC matrix, finance formulas, attendance rules, 15 `OPEN` decisions |
| [docs/OPEN_DECISIONS.md](./docs/OPEN_DECISIONS.md) | Stakeholder sign-off register (`OD-01`..`OD-15`) |
| [docs/FRONTEND_AND_UI_SPEC.md](./docs/FRONTEND_AND_UI_SPEC.md) | Design tokens, portals, Child Switcher, Rapid Attendance Sheet |
| [docs/CONFIGURATION_AND_ENV.md](./docs/CONFIGURATION_AND_ENV.md) | `wrangler.toml`, `vite.config.js`, `.env.local` / `.dev.vars`, cookies |
| [docs/DEVELOPMENT_GUIDE.md](./docs/DEVELOPMENT_GUIDE.md) | Local setup, Wrangler D1 commands, testing workflow |
| [Phase 0 Pack](./Student_Management_System_Phase_0_Architecture_Pack/phase0/) | Baseline PRD v1.2 and Phase 0 sign-off checklist |

---

## Quick Start (Local Development)

```bash
# 1. Install dependencies (Node.js >= 22 LTS)
npm install

# 2. Configure local environment variables and Wrangler Worker secrets
cp .env.example .env.local
cp .dev.vars.example .dev.vars

# 3. Apply native SQL migrations to all 8 local D1 databases
npm run db:migrate:local

# 4. Optional: seed synthetic development data (never run against production)
npm run db:seed:local

# 5. Start the vinext development server
npm run dev
```

* **Local URL:** `http://localhost:5173` *(restart `npm run dev` after editing `src/app/layout.jsx` or nested portal layouts to avoid stale dev CSS)*
* **Verification & build:**
  * `npm run lint` — ESLint across the repo
  * `npm test` — Vitest (**46 test files, 371 tests** across unit & 8-D1 integration suites)
  * `npm run build` — Production `vinext build`
  * `npm run preview` — Preview built Worker locally via `vite preview`
* **Production deploy (after verifying migrations & explicit approval):**
  * `npx wrangler d1 migrations list <db-name> --remote`
  * `npx wrangler d1 migrations apply <db-name> --remote` *(never run `seeds/dev/*` on remote)*
  * `npx wrangler deploy`

---

## Student Activation & Recovery

After registration and enrollment, an admin opens **Account Setup** on the student profile, verifies identity against the admission record, and provides the one-time setup code (24-hour expiry). Students select **Set up or recover account** on the sign-in screen to set a password. Re-issuing a code revokes active student sessions and invalidates prior passwords/codes.

---

## Synthetic Demo Accounts (Local Development Only)

Seeded in `tests/fixtures/d1/01_identity.sql` for local development and automated tests (`WHATSAPP_PROVIDER="MOCK"` masks phones and never logs OTP values):

| Role | Normalized Phone | Portal |
| :--- | :--- | :--- |
| **Super Admin** | `+919999900001` | `/admin/dashboard` |
| **Coaching Admin** | `+919999900002` | `/admin/dashboard` |
| **Teacher (Class 10 Lead)** | `+919876500001` | `/teacher/dashboard` |
| **Teacher (Regular Math)** | `+919876500002` | `/teacher/dashboard` |
| **Student** | `+919876510001` | `/student/dashboard` |
| **Parent (Multi-Child)** | `+919876520001` | `/parent/dashboard` |

---

## Security & Data Integrity Invariants

1. **Server-Side RBAC:** Every `/api/v1/*` route enforces role (`active_role` + `user_roles`) and resource isolation; UI hiding is never authorization.
2. **Atomic Integer-Paise Finance:** Invoices, payments, allocations, adjustments, reversals, and receipts execute in `DB_FINANCE.batch([...])` with integer paise (`amount_paise`).
3. **Cross-D1 Integrity & Outbox:** Cross-D1 references are soft UUIDs validated in domain services; critical mutations write atomically to domain-local `audit_outbox` for idempotent reconciliation into `DB_AUDIT.audit_logs`.
4. **Session-Scoped Enrollments & Dual Attendance:** Permanent student profiles live in `students` with yearly placements in `enrollments`; daily and period attendance remain strictly segregated.
5. **Private R2 Access Control:** All file uploads/downloads validate MIME type and size (<= 5 MB), store binaries exclusively in private R2 (`env.STORAGE`), and authorize every access on the server before returning `200`/`304`.
