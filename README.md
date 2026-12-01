# Student Management System (SMS)
### Coaching Institute + Mess Fee Management System

[![Version](https://img.shields.io/badge/PRD_Version-1.2-blue.svg)](./Student_Management_System_Phase_0_Architecture_Pack/phase0/docs/PRD_v1.2.md)
[![Architecture](https://img.shields.io/badge/Architecture-Modular_Monolith-emerald.svg)](./docs/ARCHITECTURE.md)
[![Runtime](https://img.shields.io/badge/Runtime-Cloudflare_Workers-orange.svg)](./docs/ARCHITECTURE.md)
[![Database](https://img.shields.io/badge/Database-Cloudflare_D1_(SQLite)-indigo.svg)](./docs/DATABASE_SCHEMA.md)
[![Migrations](https://img.shields.io/badge/Migrations-Wrangler_D1_SQL-yellow.svg)](./docs/CONFIGURATION_AND_ENV.md)
[![Storage](https://img.shields.io/badge/Storage-Cloudflare_R2-blue.svg)](./docs/CONFIGURATION_AND_ENV.md)

---

## 📖 Project Overview

The **Student Management System (SMS)** is a web application designed to centralize academic, administrative, and fee operations for a single coaching institution that also charges mess fees. Mess is managed strictly as an integrated fee component; hostel rooming, meal attendance, and kitchen inventory operations are excluded from the initial MVP.

### Role-Based Portals & Mobile-First Shell

The application delivers tailored, role-specific portals with strict, server-side Role-Based Access Control (RBAC), **portal-selected role login** (`active_role` persisted on `sessions` via `0002_session_active_role.sql`), and **explicit multi-role portal switching** (`POST /api/v1/auth/session/portal`). Every portal features a **mobile-optimized responsive layout** with a Top 5 bottom navigation bar and a non-overlapping secondary drawer for additional routes:

* **Super Admin / Owner & Coaching Admin:** Full institutional governance and day-to-day operations across:
  * `/admin/dashboard` — Institutional KPIs and operational overview
  * `/admin/students` — Admissions, enrollments, profiles, and R2 document attachments
  * `/admin/parents` — Parent profiles and verified parent-student linking
  * `/admin/teachers` — Faculty directory and session-scoped class/subject assignments
  * `/admin/academics` — Academic sessions, classes, sections, and subjects
  * `/admin/attendance` — Institutional daily and period attendance oversight
  * `/admin/examinations` — Exam cycles, schedules, and marks oversight
  * `/admin/timetable` — Class and faculty timetable management
  * `/admin/finance` — Fee structures, individual & **bulk class invoicing**, integer-paise payments, adjustments, reversals, and printable receipts
  * `/admin/reports` — Operational reporting with **formula-safe CSV exports**
  * `/admin/teacher-attendance` — Teacher attendance marking and review
  * `/admin/users` — User accounts and role assignments
  * `/admin/settings` — Institute configuration (`institute_settings`)
* **Teacher / Faculty (`/teacher/*`):** Class and subject assignments (supporting both `REGULAR_TEACHER` and `CLASS_TEACHER` duties), rapid attendance marking, daily performance scores/remarks, exam grading, timetable, and read-only student fee status for assigned classes.
* **Student (`/student/*`):** Read-only portal for personal profile, timetable, attendance history, daily test scores, and exam report cards. **(Student fee information is strictly hidden — `403 Forbidden` on finance routes.)**
* **Parent / Guardian (`/parent/*`):** Read-only portal with a multi-child switcher, displaying linked child's attendance, daily marks, exam results, timetable, profile, and itemized fee status (invoices, payments, pending balances, and printable receipts).

---

## 🛠️ Approved Technology Stack

* **Framework:** Next.js App Router (Full-Stack Modular Monolith).
* **Language:** **JavaScript / JSX (`.js`, `.jsx`)** across application code (Zod for runtime validation, JSDoc for typing).
* **Runtime Requirement:** **Node.js `>= 22` LTS** (required by `vinext` and `.github/workflows/ci.yml`).
* **Edge Runtime:** Cloudflare Workers (deployed via **vinext** baseline; OpenNext documented fallback).
* **Database:** **8× Cloudflare D1 (SQLite)** domain databases (**48 tables** total) across `DB_IDENTITY`, `DB_STUDENTS`, `DB_ACADEMICS`, `DB_ATTENDANCE`, `DB_PERFORMANCE`, `DB_FINANCE`, `DB_TIMETABLE`, and `DB_AUDIT`, accessed directly via request-scoped Workers bindings (`db.prepare().bind()` and atomic `db.batch([...])` — **no ORM**).
* **Migrations:** **Native Wrangler D1 SQL migrations** (`migrations/<domain>/*.sql`, tracked in per-DB `d1_migrations`). Legacy single-D1 files are archived in `docs/archive/single-d1/`.
* **File Storage:** **Cloudflare R2** (`env.STORAGE`) for student/staff photographs and document attachments, with metadata tracked in `file_objects`.
* **Financial Storage:** **Integer Paise (`amount_paise INTEGER`)** for all INR monetary calculations.
* **Authentication:** **WhatsApp OTP** with provider abstraction (`META`, `TWILIO`, or `MOCK`), hashed OTP verification, portal `active_role` binding, and secure `HttpOnly` session cookies.
* **Styling & Components:** Tailwind CSS v4 + shadcn/ui (Radix UI primitives). Light mode only, using the brand palette tokens (`--fk-blue`, `--fk-cta`, `--fk-canvas`, `--fk-surface`, `--fk-ink`, `--fk-muted`, `--fk-border`, `--fk-green`, `--fk-gold`, `--fk-danger`).

---

## 🎨 UI Highlights

* Light-mode-only responsive shell with a brand-blue top navbar, white surface cards, and grey page canvas.
* Admin dashboard with fee and attendance doughnuts, monthly collection bars, class-strength matrix, and recent payments.
* Student directory search across name, admission number, mobile/contact phone, emergency phone, and active roll number, with session/class/roll/status/gender/blood-group filters.
* Pagination is rendered at the bottom of list cards for a consistent desktop flow.
* Teacher attendance workflow at `/admin/teacher-attendance`.

---

## 📚 Technical Documentation Suite

All architectural blueprints, database schemas, and guides in `docs/` are aligned with the Phase 0 Architecture Pack and 8-D1 Workers implementation:

| Document | Purpose & Summary | Direct Link |
| :--- | :--- | :--- |
| **Development Roadmap** | Phase 0 through Phase 10 execution plan: file paths, `npm`/`wrangler` commands, OPEN gates, and exit criteria. | [docs/DEVELOPMENT_ROADMAP.md](./docs/DEVELOPMENT_ROADMAP.md) |
| **System Architecture** | Modular Monolith layout, Cloudflare Workers execution model, request-scoped D1 bindings, R2 storage, and security layers. | [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) |
| **Database Schema** | Cloudflare D1 (SQLite) relational schema, ER diagram, integer paise rules, session-based enrollments, and SQLite DDL / D1 patterns. | [docs/DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md) |
| **SQL DDL Blueprint** | Physical 8-D1 SQLite DDL reference (`PHASE_A_DATABASE_ARCHITECTURE_PROPOSAL.md`, 48 tables), indexes, and synthetic seed reference. | [docs/SQL_DDL_BLUEPRINT.md](./docs/SQL_DDL_BLUEPRINT.md) |
| **Security & RBAC Spec** | Request pipeline, CSRF/Origin checks, Web Crypto WhatsApp OTP state machine, exact SQL isolation predicates, R2 & `audit_logs`. | [docs/SECURITY_AND_RBAC_SPEC.md](./docs/SECURITY_AND_RBAC_SPEC.md) |
| **RESTful API Spec** | Next.js App Router Route Handlers (`/api/v1/*`), WhatsApp OTP lifecycle, integer paise payloads, and response envelopes. | [docs/API_SPECIFICATION.md](./docs/API_SPECIFICATION.md) |
| **Business Rules & Logic** | Domain logic: fee invoicing, payment allocations, dual attendance registers, teacher scoping, and list of 15 OPEN decisions. | [docs/BUSINESS_RULES_AND_LOGIC.md](./docs/BUSINESS_RULES_AND_LOGIC.md) |
| **Open Decisions Register** | Stakeholder sign-off matrix for all 15 canonical `OPEN` decisions mapped to blocking phases, tables, routes, and proposed pilot defaults. | [docs/OPEN_DECISIONS.md](./docs/OPEN_DECISIONS.md) |
| **Frontend & UI Spec** | WhatsApp OTP screens, role-based navigation, Parent Child Switcher, Rapid Attendance Sheet, and INR currency formatting. | [docs/FRONTEND_AND_UI_SPEC.md](./docs/FRONTEND_AND_UI_SPEC.md) |
| **Configuration & Env** | Cloudflare `wrangler.toml` (`vinext`), `vite.config.js`, D1 & R2 bindings, `.env.local` / `.dev.vars`, and session cookie policies. | [docs/CONFIGURATION_AND_ENV.md](./docs/CONFIGURATION_AND_ENV.md) |
| **Development Guide** | Local development with `npm`, Wrangler D1 emulation, Phase 0 compatibility spike checklist, native D1 SQL migrations, and tests. | [docs/DEVELOPMENT_GUIDE.md](./docs/DEVELOPMENT_GUIDE.md) |
| **Phase 0 Baseline Pack** | Approved Phase 0 Architecture Pack and sign-off checklist. | [Phase 0 Pack](./Student_Management_System_Phase_0_Architecture_Pack/phase0/) |

---

## ⚡ Quick Start

```bash
# 1. Clone the repository
git clone <your-repo-url> student-management
cd student-management

# 2. Install dependencies (Node.js >= 22 LTS / npm)
npm install

# 3. Configure local environment variables and Wrangler Worker secrets
cp .env.example .env.local
cp .dev.vars.example .dev.vars

# 4. Apply native SQL migrations (migrations/<domain>/*.sql) to all 8 local Cloudflare D1 databases
npm run db:migrate:local

# 5. Optional: seed synthetic development data from tests/fixtures/d1/ (never run against production)
npm run db:seed:local

# 6. Start the vinext development server
npm run dev
```

* **Local Application URL:** `http://localhost:5173` (default Vite / `vinext dev` port)
* **Deployed Worker URL:** `<your-worker-url>`
* **Verification & Worker Build:**
  * `npm run lint` — ESLint check across the codebase
  * `npm test` — Vitest suite covering unit tests and 8-D1 integration suites
  * `npm run build` — Production `vinext build`
  * `npm run preview` — Run the compiled Cloudflare Worker locally via `vite preview`

---

### Student activation and recovery

After registration and enrollment, an admin opens **Account Setup** on the student profile,
verifies the student or guardian against the admission record, and privately hands over the
one-time code. The student selects **Set up or recover account** on the student sign-in page
and creates a password. Codes expire after 24 hours. Issuing a replacement code revokes student
sessions and invalidates the previous password and setup code.

Identity migration `0005_student_account_setup.sql` invalidates legacy student password hashes
and revokes associated student sessions. Staff must issue setup codes to existing password users.
Keep this migration and the Worker release coordinated.

## 👥 Synthetic Demo Accounts (Local Development)

The automated OTP tests use `WHATSAPP_PROVIDER="MOCK"` with an in-process test callback. The mock provider masks the phone and does not print OTP codes. The fixtures below are for local development and tests.

The following synthetic development phone numbers are seeded in `tests/fixtures/d1/01_identity.sql`:

| Role | Normalized Phone Number | Target Portal Route |
| :--- | :--- | :--- |
| **Super Admin** | `+919999900001` | `/admin/dashboard` |
| **Coaching Admin** | `+919999900002` | `/admin/dashboard` |
| **Teacher (Class 10 Lead)** | `+919876500001` | `/teacher/dashboard` |
| **Teacher (Regular Math)** | `+919876500002` | `/teacher/dashboard` |
| **Student** | `+919876510001` | `/student/dashboard` |
| **Parent (Multi-Child)** | `+919876520001` | `/parent/dashboard` |

---

## 🔒 Security & Data Integrity Invariants

1. **Server-Side Authorization:** Every Route Handler verifies role (`active_role` + assigned `user_roles`) and resource ownership. UI hiding is never treated as authorization.
2. **Double-Entry Financial Allocations:** Payments and Invoices are decoupled via `payment_allocations` in integer paise, with atomic `DB_FINANCE.batch([...])` writes and audit outbox entries.
3. **Session-Based Enrollments:** Students retain a single permanent record in `students`, while academic placements are preserved across sessions in `enrollments`.
4. **Attendance Segregation:** Institutional daily attendance (`attendance_days`) and period attendance (`period_attendance_registers`) are tracked in separate tables to avoid double-counting.
