'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { formatEnumLabel } from '@/components/finance/finance-helpers';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { LatestNoticesCard } from '@/components/notices/latest-notices-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  ArrowRightIcon,
  CalendarIcon,
  InboxIcon,
  PlusIcon,
  UsersIcon,
  WalletIcon,
} from '@/components/ui/icons';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useApiList } from '@/lib/auth/use-api-list';
import { useSession } from '@/lib/auth/use-session';
import { formatDisplayDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import { hasAnyRole } from '@/lib/portals';

const MONTH_KEY_PATTERN = /^(\d{4})-(\d{2})$/;
const MONTH_SHORT_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  timeZone: 'UTC',
});
const MONTH_LONG_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const ATTENDANCE_ITEMS = [
  { key: 'PRESENT', label: 'Present', barClass: 'bg-fk-green', dotClass: 'bg-fk-green' },
  { key: 'LATE', label: 'Late', barClass: 'bg-gold', dotClass: 'bg-gold' },
  { key: 'LEAVE', label: 'Leave', barClass: 'bg-navy', dotClass: 'bg-navy' },
  { key: 'ABSENT', label: 'Absent', barClass: 'bg-fk-danger', dotClass: 'bg-fk-danger' },
];

const SECONDARY_ACTION_CLASS =
  'inline-flex h-10 items-center gap-1.5 rounded-lg border border-line bg-white px-3.5 text-sm font-medium text-navy transition-colors hover:border-navy hover:bg-cream-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2';

const PRIMARY_ACTION_CLASS =
  'inline-flex h-10 items-center gap-1.5 rounded-lg bg-navy px-4 text-sm font-medium text-white transition-colors hover:bg-navy-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2';

function formatMonthLabel(monthKey, style = 'short') {
  const match = typeof monthKey === 'string' ? MONTH_KEY_PATTERN.exec(monthKey.trim()) : null;
  if (!match) return monthKey || '—';
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  if (month < 1 || month > 12) return monthKey;
  const date = new Date(Date.UTC(year, month - 1, 1));
  return style === 'long' ? MONTH_LONG_FORMATTER.format(date) : MONTH_SHORT_FORMATTER.format(date);
}

function formatCompactINR(amountPaise) {
  const safe = Number.isSafeInteger(amountPaise) && amountPaise > 0 ? amountPaise : 0;
  if (safe === 0) return '₹0';
  if (safe >= 10_000_000) {
    const tenths = Math.floor(safe / 1_000_000);
    const whole = Math.floor(tenths / 10);
    const rem = tenths % 10;
    return rem === 0 ? `₹${whole}L` : `₹${whole}.${rem}L`;
  }
  if (safe >= 100_000) {
    const tenths = Math.floor(safe / 10_000);
    const whole = Math.floor(tenths / 10);
    const rem = tenths % 10;
    return rem === 0 ? `₹${whole}k` : `₹${whole}.${rem}k`;
  }
  return `₹${Math.floor(safe / 100)}`;
}

function formatPaymentMethod(method) {
  if (!method) return '—';
  return formatEnumLabel(method);
}

function calcPercent(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((numerator / denominator) * 100)));
}

function countLabel(value, singular, plural) {
  return `${value} ${value === 1 ? singular : plural}`;
}

function getOtherStrengthCount(row) {
  return Number(row?.INACTIVE ?? 0) + Number(row?.ALUMNI ?? 0) + Number(row?.LEFT ?? 0);
}

function KpiCard({ label, value, sub, valueTone = 'navy', loading = false }) {
  const valueToneClass =
    valueTone === 'green'
      ? 'text-fk-green'
      : valueTone === 'danger'
        ? 'text-fk-danger'
        : 'text-navy';

  return (
    <Card className="p-4 sm:p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-fk-muted">{label}</p>
      {loading ? (
        <div role="status" aria-label={`Loading ${label}`} className="mt-2.5 space-y-2">
          <div className="h-8 w-24 animate-pulse rounded-md bg-cream-2" />
          <div className="h-3.5 w-28 animate-pulse rounded bg-cream-2" />
        </div>
      ) : (
        <>
          <p
            className={`mt-2 break-words font-serif text-2xl font-bold leading-tight tabular-nums sm:text-3xl ${valueToneClass}`}
          >
            {value}
          </p>
          <p className="mt-1.5 text-xs text-fk-muted">{sub}</p>
        </>
      )}
    </Card>
  );
}

function FeeCollectionCard({ finance, collection }) {
  const netBilledPaise = finance?.netBilledPaise ?? 0;
  const appliedPaise = finance?.appliedPaise ?? 0;
  const collectedPct = calcPercent(appliedPaise, netBilledPaise);
  const months = Array.isArray(collection?.months) ? collection.months : [];
  const maxMonthPaise = months.reduce((max, item) => Math.max(max, item.amountPaise ?? 0), 0);
  const hasMonthlyTotal = maxMonthPaise > 0;
  const monthlySummary = months
    .map((m) => `${formatMonthLabel(m.month, 'long')}: ${formatINR(m.amountPaise ?? 0)}`)
    .join(', ');

  return (
    <Card className="flex flex-col lg:col-span-3">
      <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
        <div>
          <h2 className="font-serif text-lg font-semibold text-navy">Fee Collection</h2>
          <p className="text-xs text-fk-muted">All billing periods</p>
        </div>
        <Link
          href="/admin/finance"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-navy hover:underline"
        >
          <span>Open Finance</span>
          <ArrowRightIcon className="h-3.5 w-3.5" />
        </Link>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-6 pt-0">
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span className="font-medium text-fk-ink">Applied to invoices</span>
            <span className="font-semibold text-navy tabular-nums">{collectedPct}% collected</span>
          </div>
          <div
            role="progressbar"
            aria-label="Fee collection progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={collectedPct}
            className="mt-2 h-3 w-full overflow-hidden rounded-full bg-cream-2"
          >
            <div
              className="h-full rounded-full bg-fk-green transition-all duration-300"
              style={{ width: `${collectedPct}%` }}
            />
          </div>
          <p className="mt-1.5 text-xs text-fk-muted">
            {netBilledPaise > 0
              ? `${formatINR(appliedPaise)} applied of ${formatINR(netBilledPaise)} net billed`
              : 'No billed fees recorded yet.'}
          </p>
        </div>

        <div className="border-t border-line pt-4">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-xs font-semibold text-navy">Last 6 months posted payments</p>
            {collection?.fromDate && collection?.throughDate ? (
              <p className="text-[11px] text-fk-muted">
                {formatDisplayDate(collection.fromDate)} – {formatDisplayDate(collection.throughDate)}
              </p>
            ) : null}
          </div>

          {months.length === 0 ? (
            <p className="py-6 text-center text-sm text-fk-muted">No monthly collection data yet.</p>
          ) : (
            <div
              role="img"
              aria-label={`Monthly posted payments: ${monthlySummary}`}
              className="grid grid-cols-6 gap-2 sm:gap-3"
            >
              {months.map((item, index) => {
                const amountPaise = item.amountPaise ?? 0;
                const isLatest = index === months.length - 1;
                const barHeightPct =
                  hasMonthlyTotal && amountPaise > 0
                    ? Math.max(6, Math.round((amountPaise / maxMonthPaise) * 100))
                    : 0;
                const fullMonth = formatMonthLabel(item.month, 'long');
                const shortMonth = formatMonthLabel(item.month, 'short');
                const barColorClass = isLatest ? 'bg-gold' : 'bg-navy';

                return (
                  <div
                    key={item.month}
                    title={`${fullMonth}: ${formatINR(amountPaise)}`}
                    className="flex min-w-0 flex-col items-center gap-1.5"
                  >
                    <span className="truncate text-[10px] font-medium text-fk-muted tabular-nums sm:text-[11px]">
                      {formatCompactINR(amountPaise)}
                    </span>
                    <div className="flex h-28 w-full items-end rounded-t-md bg-cream/60 px-0.5 sm:px-1.5">
                      {amountPaise > 0 ? (
                        <div
                          className={`w-full rounded-t-md transition-all duration-300 ${barColorClass}`}
                          style={{ height: `${barHeightPct}%` }}
                        />
                      ) : (
                        <div className="h-[2px] w-full rounded-full bg-line" />
                      )}
                    </div>
                    <span
                      className={`text-xs ${isLatest ? 'font-semibold text-navy' : 'font-medium text-fk-muted'}`}
                    >
                      {shortMonth}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {months.length > 0 && !hasMonthlyTotal ? (
            <p className="mt-2 text-center text-xs text-fk-muted">
              No posted payments in this 6-month window.
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function AttendanceOverviewCard({ attendance, academicSession }) {
  const counts = ATTENDANCE_ITEMS.map((item) => ({
    ...item,
    count: Number(attendance?.[item.key] ?? 0),
  }));
  const total = counts.reduce((sum, item) => sum + item.count, 0);
  const presentAndLate = Number(attendance?.PRESENT ?? 0) + Number(attendance?.LATE ?? 0);
  const attendanceRate = calcPercent(presentAndLate, total);
  const breakdownLabel = counts.map((item) => `${item.count} ${item.label.toLowerCase()}`).join(', ');

  return (
    <Card className="flex flex-col lg:col-span-2">
      <CardHeader className="pb-3">
        <h2 className="font-serif text-lg font-semibold text-navy">Session Attendance</h2>
        <p className="text-xs text-fk-muted">Active session daily records</p>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-center gap-5 pt-0">
        {total === 0 ? (
          <p className="py-6 text-sm text-fk-muted">
            {academicSession
              ? 'No daily attendance recorded for this session yet.'
              : 'Activate an academic session to see attendance.'}
          </p>
        ) : (
          <>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="font-serif text-3xl font-bold leading-none text-navy tabular-nums">
                  {attendanceRate}%
                </p>
                <p className="mt-1 text-xs text-fk-muted">Present or late</p>
              </div>
              <p className="text-xs font-medium text-fk-muted tabular-nums">
                {countLabel(total, 'record', 'records')}
              </p>
            </div>

            <div
              role="img"
              aria-label={`Active session daily attendance: ${breakdownLabel}`}
              className="flex h-3 w-full overflow-hidden rounded-full bg-cream-2"
            >
              {counts.map((item) =>
                item.count > 0 ? (
                  <div
                    key={item.key}
                    title={`${item.label}: ${item.count} (${calcPercent(item.count, total)}%)`}
                    className={`h-full ${item.barClass}`}
                    style={{ width: `${(item.count / total) * 100}%` }}
                  />
                ) : null
              )}
            </div>

            <dl className="space-y-2.5 border-t border-line pt-4">
              {counts.map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-3 text-sm">
                  <dt className="flex items-center gap-2 text-fk-ink">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.dotClass}`} />
                    <span>{item.label}</span>
                  </dt>
                  <dd className="flex items-center gap-3 tabular-nums">
                    <span className="font-semibold text-navy">{item.count}</span>
                    <span className="w-9 text-right text-xs text-fk-muted">
                      {calcPercent(item.count, total)}%
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ClassStrengthCard({ classMatrix, academicSession }) {
  const showOtherColumn = classMatrix.some((row) => getOtherStrengthCount(row) > 0);

  return (
    <Card className="lg:col-span-3">
      <CardHeader className="pb-3">
        <h2 className="font-serif text-lg font-semibold text-navy">Class Strength</h2>
        <p className="text-xs text-fk-muted">
          {academicSession ? academicSession.name : 'No active academic session'}
        </p>
      </CardHeader>
      <CardContent className="pt-0">
        {classMatrix.length === 0 ? (
          <p className="py-4 text-sm text-fk-muted">
            No class data available for the active session.
          </p>
        ) : (
          <Table variant="plain">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Class</TableHead>
                <TableHead className="text-right">Active</TableHead>
                {showOtherColumn ? (
                  <TableHead className="text-right text-fk-muted">Other</TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {classMatrix.map((row) => {
                const otherCount = getOtherStrengthCount(row);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium text-navy">
                      {row.name}
                      {row.section ? ` - ${row.section}` : ''}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-navy">
                      {Number(row.ACTIVE ?? 0)}
                    </TableCell>
                    {showOtherColumn ? (
                      <TableCell className="text-right tabular-nums text-fk-muted">
                        {otherCount}
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function RecentPaymentsCard({ recentPayments }) {
  const rows = recentPayments.data.slice(0, 5);

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
        <div>
          <h2 className="font-serif text-lg font-semibold text-navy">Recent Payments</h2>
          <p className="text-xs text-fk-muted">Latest posted receipts</p>
        </div>
        <Link
          href="/admin/finance?tab=payments"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-navy hover:underline"
        >
          <span>View all</span>
          <ArrowRightIcon className="h-3.5 w-3.5" />
        </Link>
      </CardHeader>
      <CardContent className="pt-0">
        {recentPayments.loading ? (
          <div role="status" aria-label="Loading recent payments" className="space-y-2.5">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="h-14 w-full animate-pulse rounded-xl bg-cream-2" />
            ))}
          </div>
        ) : recentPayments.errorMsg ? (
          <ErrorBanner
            title="Unable to load recent payments"
            message={recentPayments.errorMsg}
            onRetry={recentPayments.reload}
          />
        ) : rows.length === 0 ? (
          <p className="py-4 text-sm text-fk-muted">No posted payments yet.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((payment) => {
              const paymentDateValue =
                payment.paymentDate ||
                (typeof payment.createdAt === 'string' ? payment.createdAt.slice(0, 10) : '');
              const receiptLabel = payment.receipt?.receiptNumber || 'Payment';

              return (
                <li key={payment.id}>
                  <Link
                    href="/admin/finance?tab=payments"
                    className="flex items-center justify-between gap-3 rounded-xl border border-line bg-cream/40 px-3.5 py-2.5 text-sm transition-colors hover:border-navy/30 hover:bg-cream-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-navy">{receiptLabel}</p>
                      <p className="truncate text-xs text-fk-muted">
                        {formatDisplayDate(paymentDateValue)} · {formatPaymentMethod(payment.paymentMethod)}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold text-fk-green tabular-nums">
                      {formatINR(payment.amountPaidPaise)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function OverviewSkeleton() {
  return (
    <div role="status" aria-label="Loading dashboard overview" className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="h-72 animate-pulse bg-cream-2/60 lg:col-span-3" />
        <Card className="h-72 animate-pulse bg-cream-2/60 lg:col-span-2" />
      </div>
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="h-56 animate-pulse bg-cream-2/60 lg:col-span-3" />
        <Card className="h-56 animate-pulse bg-cream-2/60 lg:col-span-2" />
      </div>
    </div>
  );
}

export default function AdminDashboardPage() {
  const {
    sessionData,
    loading: sessionLoading,
    errorMsg: sessionError,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);
  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);

  const activeStudents = useApiList(
    isAuthorized ? '/api/v1/students?lifecycleStatus=ACTIVE&pageSize=1' : null
  );
  const recentPayments = useApiList(
    isAuthorized ? '/api/v1/finance/payments?status=POSTED&pageSize=5' : null
  );

  const [overview, setOverview] = useState(null);
  const [overviewError, setOverviewError] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);

  useEffect(() => {
    if (!isAuthorized) return undefined;
    let active = true;
    apiFetch('/api/v1/reports/dashboard')
      .then(({ data }) => {
        if (active) setOverview(data);
      })
      .catch((error) => {
        if (!active) return;
        const message =
          error?.status === 503
            ? 'Live totals are temporarily unavailable. Please try again in a moment.'
            : error?.message || 'Unable to load dashboard totals.';
        setOverviewError(message);
      });
    return () => {
      active = false;
    };
  }, [isAuthorized, refreshCount]);

  function retryAll() {
    activeStudents.reload();
    recentPayments.reload();
    setOverview(null);
    setOverviewError('');
    setRefreshCount((value) => value + 1);
  }

  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const overviewLoading = !overview && !overviewError;
  const finance = overview?.finance;
  const collection = overview?.collection;
  const academicSession = overview?.academicSession ?? null;
  const classMatrix = overview?.classStrength ?? [];

  const sessionRangeLabel =
    academicSession?.startDate && academicSession?.endDate
      ? `${academicSession.name} · ${formatDisplayDate(academicSession.startDate)} – ${formatDisplayDate(academicSession.endDate)}`
      : academicSession?.name || 'No active academic session';

  const overdueCount = finance?.overdueCount ?? 0;

  if (sessionLoading) {
    return (
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={4} />
      </PageContainer>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner
          title="Session check failed"
          message={sessionError || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </PageContainer>
    );
  }

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Dashboard"
      activePath="/admin/dashboard"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <PortalRoleGuard
        sessionData={sessionData}
        allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-5 lg:space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3 sm:items-center">
            <div className="min-w-0 space-y-2">
              <h1 className="font-serif text-2xl font-bold text-navy">
                {isSuperAdmin ? 'Super Admin Dashboard' : 'Admin Dashboard'}
              </h1>
              {overview ? (
                <p className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-cream-2 px-3 py-1 text-xs font-medium text-navy">
                  <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-gold-text" />
                  <span className="truncate">{sessionRangeLabel}</span>
                </p>
              ) : overviewLoading ? (
                <div className="h-6 w-52 animate-pulse rounded-full bg-cream-2" />
              ) : null}
            </div>
            <Button variant="outline" size="sm" onClick={retryAll} className="h-9 shrink-0">
              Refresh
            </Button>
          </div>

          <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
            <Link href="/admin/students/new" className={PRIMARY_ACTION_CLASS}>
              <PlusIcon className="h-4 w-4" />
              <span>New Admission</span>
            </Link>
            <Link href="/admin/attendance" className={SECONDARY_ACTION_CLASS}>
              <CalendarIcon className="h-4 w-4" />
              <span>Mark Attendance</span>
            </Link>
            <Link href="/admin/finance?tab=payments" className={SECONDARY_ACTION_CLASS}>
              <WalletIcon className="h-4 w-4" />
              <span>Record Payment</span>
            </Link>
            <Link href="/admin/finance?tab=invoices" className={SECONDARY_ACTION_CLASS}>
              <span>Fees &amp; Invoices</span>
            </Link>
            {isSuperAdmin ? (
              <Link href="/admin/users" className={SECONDARY_ACTION_CLASS}>
                <UsersIcon className="h-4 w-4" />
                <span>Admins</span>
              </Link>
            ) : null}
            {isSuperAdmin ? (
              <Link href="/admin/admission-queries" className={SECONDARY_ACTION_CLASS}>
                <InboxIcon className="h-4 w-4" />
                <span>Admission Query</span>
              </Link>
            ) : null}
          </nav>

          {activeStudents.errorMsg ? (
            <ErrorBanner
              title="Unable to load active student count"
              message={activeStudents.errorMsg}
              onRetry={activeStudents.reload}
            />
          ) : null}

          <section
            aria-label="Key totals"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4"
          >
            <KpiCard
              label="Active Students"
              loading={activeStudents.loading}
              value={activeStudents.errorMsg ? '—' : activeStudents.total}
              sub={
                overview
                  ? countLabel(overview.classCount ?? 0, 'class', 'classes')
                  : 'Currently enrolled'
              }
            />
            <KpiCard
              label="Fees Collected"
              loading={overviewLoading}
              value={finance ? formatINR(finance.collectedPaise) : '—'}
              valueTone={finance ? 'green' : 'navy'}
              sub={
                finance
                  ? countLabel(finance.postedPaymentCount ?? 0, 'posted payment', 'posted payments')
                  : 'Posted payments'
              }
            />
            <KpiCard
              label="Fees Outstanding"
              loading={overviewLoading}
              value={finance ? formatINR(finance.outstandingPaise) : '—'}
              sub={finance ? `of ${formatINR(finance.netBilledPaise)} billed` : 'Balance due'}
            />
            <KpiCard
              label="Overdue Invoices"
              loading={overviewLoading}
              value={finance ? overdueCount : '—'}
              valueTone={finance && overdueCount > 0 ? 'danger' : 'navy'}
              sub={
                collection?.throughDate
                  ? `as of ${formatDisplayDate(collection.throughDate)}`
                  : 'Past due date'
              }
            />
          </section>

          {overviewError ? (
            <ErrorBanner
              title="Unable to load live totals"
              message={overviewError}
              onRetry={retryAll}
            />
          ) : null}

          {overview ? (
            <>
              <section aria-label="Overview" className="grid gap-4 lg:grid-cols-5">
                <FeeCollectionCard finance={finance} collection={collection} />
                <AttendanceOverviewCard
                  attendance={overview.attendance}
                  academicSession={academicSession}
                />
              </section>

              <section aria-label="Class and payment activity" className="grid gap-4 lg:grid-cols-5">
                <ClassStrengthCard classMatrix={classMatrix} academicSession={academicSession} />
                <RecentPaymentsCard recentPayments={recentPayments} />
              </section>
            </>
          ) : overviewLoading ? (
            <OverviewSkeleton />
          ) : (
            <section aria-label="Recent payments" className="grid gap-4 lg:grid-cols-5">
              <div className="lg:col-span-5">
                <RecentPaymentsCard recentPayments={recentPayments} />
              </div>
            </section>
          )}

          <section aria-label="Latest notices">
            <LatestNoticesCard
              viewAllHref="/admin/notices"
              queryParams={{ status: 'PUBLISHED', includeExpired: 'false' }}
            />
          </section>

          <footer className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-4 text-sm text-fk-muted">
            <span className="text-xs font-semibold uppercase tracking-wider text-fk-muted">
              More
            </span>
            {[
              { label: 'Timetable', href: '/admin/timetable' },
              { label: 'Examinations', href: '/admin/examinations' },
              { label: 'Reports', href: '/admin/reports' },
              ...(isSuperAdmin ? [{ label: 'Settings', href: '/admin/settings' }] : []),
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="font-medium text-fk-muted transition-colors hover:text-navy hover:underline"
              >
                {item.label}
              </Link>
            ))}
          </footer>
        </div>
      </PortalRoleGuard>
    </PortalShell>
  );
}
