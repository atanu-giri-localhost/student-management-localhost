# Desktop UI/UX Cleanup Plan

Status: proposed (plan only, no code changes)
Scope: desktop layouts for admin, teacher, parent, and student portals plus shared shell/components. Mobile polish is already applied and must not regress.

## 1. Goals

- Make every desktop page feel like one product: same shell, spacing, type scale, card density, table behavior, and action placement.
- Improve scanability of data-heavy admin screens (students, finance, attendance, examinations, reports).
- Standardize page headers, section headers, KPI rows, filters, tables, and pagination.
- Preserve accessibility, dark mode, and the existing 7-D1/API behavior.

## 2. Non-goals

- No new business rules, schema changes, API changes, or role/permission changes.
- No mobile redesign; keep the current compact mobile treatment.
- No new UI framework or dependency beyond the already-installed `chart.js`.

## 3. Current desktop inventory

- Shell: `src/components/layout/portal-shell.jsx` already provides a fixed 64-unit sidebar, sticky topbar, and `PageContainer size="wide"`.
- Container: `src/components/layout/PageContainer.jsx` supports `compact | standard | wide | full`; only auth/landing and `admin/students/new` still hand-roll `max-w-*`.
- Headers: `SectionHeader` is used on most pages but is hidden below `sm` on many, and a few pages omit `hidden sm:flex` (`admin/reports`, `student/*`), causing inconsistent desktop hierarchy.
- KPI rows: `StatCard` is used with mixed grid definitions (`grid-cols-2`, `sm:grid-cols-2`, `lg:grid-cols-2`, `lg:grid-cols-3`, `lg:grid-cols-4`).
- Tables: shared `Table` already wraps in `overflow-x-auto`; desktop density and column alignment are inconsistent, and long tables lack sticky headers.
- Filters/pagination: pagination was just moved to the bottom of list cards across admin/teacher pages; remaining work is visual consistency of the bottom bar.
- Dashboard: `admin/dashboard` now has KPI cards, fee/attendance doughnuts, monthly collection bars, class-strength matrix, recent payments, and quick links; desktop grid needs a final hierarchy pass.
- Forms: new/edit pages use ad-hoc widths and action placement; no shared sticky desktop action bar.

## 4. Desktop design rules to enforce

1. One page shell: every portal page renders inside `PortalShell` + `PageContainer size="wide"`; no page-level `max-w-*` except auth/landing.
2. One spacing rhythm: page sections `space-y-4 lg:space-y-6`; card internals `p-4 lg:p-5`; table cells stay compact.
3. One header pattern: `SectionHeader` always visible on desktop (`hidden sm:flex`), title `text-lg lg:text-xl`, description `text-sm`, actions right-aligned on `lg`.
4. One KPI pattern: `grid grid-cols-2 lg:grid-cols-4` for primary metrics; `lg:grid-cols-3` only when exactly three metrics; avoid `lg:grid-cols-2` KPI blocks.
5. One table pattern: shared `Table`, sticky header on `lg`, right-align numeric/currency columns, `tabular-nums`, truncate long text with title tooltip, bottom pagination bar.
6. One action pattern: primary action top-right of the page header; row actions in a right-aligned cell; destructive actions use outline/destructive and confirmation.
7. One empty/loading/error pattern: `LoadingSkeleton` inside card, `EmptyState` with one clear next action, `ErrorBanner` with retry.
8. Accessibility: visible focus rings, 44px desktop click targets for icon buttons, semantic table headers, chart `aria-label`, and no color-only status.

## 5. Page-by-page changes

### Shared shell and components

- `src/components/layout/portal-shell.jsx`: keep current shell; add a desktop content max-width guard only if a page escapes `wide`.
- `src/components/layout/SectionHeader.jsx`: standardize title/description/action alignment; ensure `hidden sm:flex` is the default.
- `src/components/data-display/stat-card.jsx`: add optional `icon`/`trend` slots and a denser `sm` type scale.
- `src/components/ui/table.jsx`: add sticky header support and a `density` variant (`comfortable` default, `compact` for admin data grids).
- `src/components/layout/list-controls.jsx`: align bottom `ListPagination` bar height and border with card footer.

### Admin

- `admin/dashboard`: arrange as 12-column desktop grid — 4 KPI cards, 2 chart cards + 1 trend card, full-width matrix, recent payments + quick links side by side.
- `admin/students`, `admin/teachers`, `admin/parents`, `admin/users`: consistent card header, filter row, bottom pagination, sticky table header, right-aligned actions.
- `admin/finance`: tab-specific KPI strip, invoice/payment/receipt/reversal/adjustment tables with aligned money columns and bottom pagination; keep setup cards two-column on `lg`.
- `admin/attendance`: daily/period/summary/corrections tabs share one card header + bottom pagination; registers use compact density.
- `admin/examinations`: exam list, papers, grading scales, and performance records share table density and bottom pagination.
- `admin/reports`: one report card with header, filters, table, and bottom pagination; CSV action stays top-right.
- `admin/academics`, `admin/timetable`: tab cards with consistent header/spacing; calendar and room tables use sticky headers.
- `admin/settings`, `admin/students/new`, `admin/students/[id]`, `admin/teachers/[id]`: two-column desktop forms, sticky footer actions, consistent section cards.

### Teacher

- `teacher/dashboard`, `my-classes`, `attendance`, `assigned-fees`, `examinations`, `performance`, `timetable`: one KPI row, one primary table/card, bottom pagination where lists exist, and a single page-level action.

### Parent and student

- `parent/*` and `student/*`: keep read-only hierarchy; standardize child switcher placement, KPI row, and card headers; ensure `SectionHeader` is visible on desktop.
- `student/results`, `student/attendance`, `student/performance`, `student/timetable`: consistent card grid and table density with parent portal.

### Auth and landing

- `src/app/page.jsx`, `src/app/(auth)/login/page.jsx`, `src/app/(auth)/verify-otp/page.jsx`: keep existing `max-w-*`; only align header/footer spacing and focus states.

## 6. Phased execution

Phase A — shared primitives (no page behavior change)
- Update `SectionHeader`, `StatCard`, `Table`, `ListPagination`.
- Add desktop density/sticky-header props with backward-compatible defaults.

Phase B — admin data pages
- Apply header/KPI/table/pagination rules to students, teachers, parents, users, finance, attendance, examinations, reports, academics, timetable.
- Verify each page at 1280px, 1440px, and 1920px widths.

Phase C — dashboards and forms
- Re-grid admin dashboard; align teacher/parent/student dashboards.
- Convert new/edit/detail pages to two-column desktop forms with sticky actions.

Phase D — verification
- `npx eslint src tests`
- `npx vitest run tests/unit`
- `npx vitest run tests/integration`
- `npm run build`
- Manual desktop pass: navigation, tables, charts, dark mode, keyboard focus, and no horizontal page overflow.

## 7. Acceptance criteria

- Every portal page uses the shared shell and `PageContainer size="wide"`.
- Every desktop list has one header, one filter row, one table, and one bottom pagination bar.
- KPI grids follow the 2/3/4 rule with no mixed `lg:grid-cols-2` KPI blocks.
- Tables have sticky headers on desktop, aligned numeric columns, and no page-level horizontal scroll.
- Charts have descriptive `aria-label`s and readable legends/tooltips.
- No new dependencies, API calls, schema changes, or role-permission changes.
- Lint, unit tests, integration tests, and production build pass.

## 8. Risks and mitigations

- Risk: sticky headers + overflow containers can clip. Mitigation: test at 1280/1440/1920 and keep wrapper `overflow-x-auto`.
- Risk: dense admin tables reduce readability. Mitigation: use `compact` density only on admin grids; keep comfortable density elsewhere.
- Risk: chart.js bundle size. Mitigation: single shared `ChartPanel`, destroy on unmount, no SSR import.
- Risk: mobile regressions from desktop spacing. Mitigation: keep mobile classes unchanged and verify 390px width.