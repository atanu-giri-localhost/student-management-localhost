'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ChartPanel } from '@/components/dashboard/chart-panel';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { cn } from '@/lib/utils';

const CLASS_STATUS_COLUMNS = [
  { key: 'ACTIVE', label: 'Active' },
  { key: 'INACTIVE', label: 'Inactive' },
  { key: 'ALUMNI', label: 'Alumni' },
  { key: 'LEFT', label: 'Left' },
];

const DOUGHNUT_OPTIONS = { cutout: '68%', plugins: { legend: { display: true, position: 'bottom' } } };
const FEE_CHART_OPTIONS = {
  ...DOUGHNUT_OPTIONS,
  plugins: {
    ...DOUGHNUT_OPTIONS.plugins,
    tooltip: { callbacks: { label: ({ label, parsed }) => `${label}: ${formatINR(parsed)}` } },
  },
};
const COLLECTION_CHART_OPTIONS = {
  scales: { y: { beginAtZero: true, ticks: { precision: 0, callback: (value) => formatINR(Math.round(Number(value))) } } },
  plugins: { tooltip: { callbacks: { label: ({ parsed }) => formatINR(parsed.y) } } },
};

function FeeBar({ label, valuePaise, maxPaise, tone }) {
  const pct = maxPaise > 0 ? Math.round((valuePaise / maxPaise) * 100) : 0;
  const toneClass =
    tone === 'emerald' ? 'bg-fk-green/100' : tone === 'rose' ? 'bg-fk-danger/100' : 'bg-fk-muted ';
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-fk-muted ">
        <span>{label}</span>
        <span className="font-semibold text-fk-ink ">{formatINR(valuePaise)}</span>
      </div>
      <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-fk-canvas ">
        <div className={cn('h-full rounded-full', toneClass)} style={{ width: `${pct}%` }} />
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

  const students = useApiList(isAuthorized ? '/api/v1/students?pageSize=1' : null);
  const activeStudents = useApiList(isAuthorized ? '/api/v1/students?lifecycleStatus=ACTIVE&pageSize=1' : null);
  const teachers = useApiList(isAuthorized ? '/api/v1/teachers?pageSize=1' : null);
  const parents = useApiList(isAuthorized && !isSuperAdmin ? '/api/v1/parents?pageSize=1' : null);
  const users = useApiList(isAuthorized && isSuperAdmin ? '/api/v1/users?pageSize=1' : null);
  const exams = useApiList(isAuthorized ? '/api/v1/examinations?pageSize=1' : null);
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
      .then(({ data }) => { if (active) setOverview(data); })
      .catch((error) => {
        if (!active) return;
        const status = error?.status;
        const message =
          status === 503
            ? 'The dashboard service is temporarily unavailable in this environment. Please run the app via WSL2 or deploy to Cloudflare to view live totals.'
            : error?.message || 'Unable to load totals.';
        setOverviewError(message);
      });
    return () => { active = false; };
  }, [isAuthorized, refreshCount]);

  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const counts = [students, activeStudents, teachers, isSuperAdmin ? users : parents, exams];
  const listErrors = [...new Set(counts.map((list) => list.errorMsg).filter(Boolean))];

  function retryAllCounts() {
    counts.forEach((list) => list.reload());
    recentPayments.reload();
    setOverview(null);
    setOverviewError('');
    setRefreshCount((value) => value + 1);
  }

  const count = (list) => list.loading || list.errorMsg ? '—' : list.total;
  const finance = overview?.finance;
  const academicSession = overview?.academicSession;
  const academicScope = academicSession
    ? `${academicSession.name} · ${formatDisplayDate(academicSession.startDate)} to ${formatDisplayDate(academicSession.endDate)}`
    : 'No active academic session';
  const attendance = overview?.attendance;
  const collection = overview?.collection;
  const classMatrix = overview?.classStrength ?? [];
  const recentPaymentRows = recentPayments.data;

  const feeChartData = useMemo(() => ({
    labels: ['Covered by payments', 'Outstanding'],
    datasets: [{
      data: [finance?.appliedPaise ?? 0, finance?.outstandingPaise ?? 0],
      backgroundColor: ['#388E3C', '#FF6161'],
      borderWidth: 0,
    }],
  }), [finance]);
  const attendanceChartData = useMemo(() => ({
    labels: ['Present', 'Absent', 'Late', 'Leave'],
    datasets: [{
      data: [attendance?.PRESENT ?? 0, attendance?.ABSENT ?? 0, attendance?.LATE ?? 0, attendance?.LEAVE ?? 0],
      backgroundColor: ['#388E3C', '#FF6161', '#FFC200', '#2874F0'],
      borderWidth: 0,
    }],
  }), [attendance]);
  const monthlyCollectionData = useMemo(() => ({
    labels: collection?.months.map(({ month }) => month) ?? [],
    datasets: [{
      label: 'Posted payments',
      data: collection?.months.map(({ amountPaise }) => amountPaise) ?? [],
      backgroundColor: '#2874F0',
      borderRadius: 6,
      maxBarThickness: 28,
    }],
  }), [collection]);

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
        <div className="mx-auto w-full max-w-7xl space-y-3.5 sm:space-y-6">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold text-fk-ink">
                {isSuperAdmin ? 'Super Admin Dashboard' : 'Admin Dashboard'}
              </h1>
              <p className="text-xs text-fk-muted">Institute overview at a glance.</p>
            </div>
            <Button variant="outline" size="sm" onClick={retryAllCounts} className="h-9 shrink-0">
              Refresh
            </Button>
          </div>

          {listErrors.length > 0 ? (
            <ErrorBanner
              title="Some dashboard metrics failed to load"
              message={listErrors.join(' · ')}
              onRetry={retryAllCounts}
            />
          ) : null}

          <StatStrip
            items={[
              { label: 'Students', value: count(students), color: 'blue' },
              { label: 'Active', value: count(activeStudents), color: 'green' },
              { label: 'Teachers', value: count(teachers), color: 'ink' },
              isSuperAdmin
                ? { label: 'Users', value: count(users), color: 'ink' }
                : { label: 'Parents', value: count(parents), color: 'ink' },
              { label: 'Classes', value: overview?.classCount ?? '—', color: 'ink' },
              { label: 'Exams', value: count(exams), color: 'ink' },
              { label: 'Invoices', value: finance?.invoiceCount ?? '—', color: 'ink' },
              { label: 'Overdue', value: finance?.overdueCount ?? '—', color: 'orange' },
              { label: 'Outstanding', value: finance ? formatINR(finance.outstandingPaise) : '—', color: 'danger' },
            ]}
          />

          {overviewError ? (
            <ErrorBanner title="Unable to load dashboard totals" message={overviewError} onRetry={retryAllCounts} />
          ) : overview ? (
            <>
              <Card>
                <CardHeader className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                  <div>
                    <CardTitle>Fee Ledger Summary</CardTitle>
                    <CardDescription>
                      All billing periods · Overdue as of {formatDisplayDate(collection.throughDate)}
                    </CardDescription>
                  </div>
                  <Link href="/admin/finance" className="text-xs font-medium text-fk-blue hover:underline">
                    Open Finance Ledger
                  </Link>
                </CardHeader>
                <CardContent className="grid gap-4 px-3.5 pb-4 sm:px-5 lg:grid-cols-2">
                  <StatStrip items={[
                    { label: 'Payments collected', value: formatINR(finance.collectedPaise), color: 'green' },
                    { label: 'Posted payments', value: finance.postedPaymentCount, color: 'ink' },
                    { label: 'Overdue invoices', value: finance.overdueCount, color: 'danger' },
                  ]} />
                  <div className="space-y-3">
                    <FeeBar label="Covered by payments" valuePaise={finance.appliedPaise} maxPaise={finance.netBilledPaise} tone="emerald" />
                    <FeeBar label="Outstanding" valuePaise={finance.outstandingPaise} maxPaise={finance.netBilledPaise} tone="rose" />
                    <FeeBar label="Net billed" valuePaise={finance.netBilledPaise} maxPaise={finance.netBilledPaise} />
                  </div>
                </CardContent>
              </Card>

              <div className="grid gap-3.5 sm:gap-4 lg:grid-cols-3">
                <Card className="flex flex-col">
                  <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                    <CardTitle>Fee Overview</CardTitle>
                    <CardDescription>Net billed across all billing periods</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-1 items-center justify-center px-3.5 pb-4 sm:px-5">
                    {finance.netBilledPaise > 0 ? (
                      <ChartPanel
                        type="doughnut"
                        data={feeChartData}
                        height={200}
                        ariaLabel={`Net billed: ${formatINR(finance.appliedPaise)} covered by payments, ${formatINR(finance.outstandingPaise)} outstanding`}
                        options={FEE_CHART_OPTIONS}
                      />
                    ) : <p className="text-sm text-fk-muted">No net billed fees.</p>}
                  </CardContent>
                </Card>

                <Card className="flex flex-col">
                  <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                    <CardTitle>Daily Attendance</CardTitle>
                    <CardDescription>{academicScope}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-1 items-center justify-center px-3.5 pb-4 sm:px-5">
                    {attendance && Object.values(attendance).some(Boolean) ? (
                      <ChartPanel
                        type="doughnut"
                        data={attendanceChartData}
                        height={200}
                        ariaLabel={`Daily attendance: ${attendance.PRESENT} present, ${attendance.ABSENT} absent, ${attendance.LATE} late, ${attendance.LEAVE} on leave`}
                        options={DOUGHNUT_OPTIONS}
                      />
                    ) : <p className="text-sm text-fk-muted">
                      {academicSession ? 'No daily attendance recorded for this session.' : 'Activate an academic session to see attendance.'}
                    </p>}
                  </CardContent>
                </Card>

                <Card className="flex flex-col">
                  <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                    <CardTitle>Monthly Collection</CardTitle>
                    <CardDescription>
                      Posted payments · {formatDisplayDate(collection.fromDate)} to {formatDisplayDate(collection.throughDate)}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-1 items-center px-3.5 pb-4 sm:px-5">
                    <ChartPanel
                      type="bar"
                      data={monthlyCollectionData}
                      height={200}
                      ariaLabel={collection.months.map(({ month, amountPaise }) => `${month}: ${formatINR(amountPaise)}`).join(', ')}
                      options={COLLECTION_CHART_OPTIONS}
                    />
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-3.5 sm:gap-4 lg:grid-cols-5">
                <Card className="lg:col-span-3">
                  <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                    <CardTitle>Class Strength</CardTitle>
                    <CardDescription>{academicScope}</CardDescription>
                  </CardHeader>
                  <CardContent className="px-3.5 pb-4 sm:px-5">
                    {classMatrix.length === 0 ? (
                      <p className="text-sm text-fk-muted">No class data available for the active session.</p>
                    ) : (
                      <Table variant="plain" className="min-w-[420px]">
                        <TableHeader>
                          <TableRow className="hover:bg-transparent">
                            <TableHead>Class</TableHead>
                            {CLASS_STATUS_COLUMNS.map(({ key, label }) => (
                              <TableHead key={key} className="text-center">{label}</TableHead>
                            ))}
                            <TableHead className="text-center">Total</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {classMatrix.map((row) => (
                            <TableRow key={row.id}>
                              <TableCell className="font-medium">
                                {row.name}{row.section ? ` - ${row.section}` : ''}
                              </TableCell>
                              {CLASS_STATUS_COLUMNS.map(({ key }) => (
                                <TableCell key={key} className="text-center tabular-nums">{row[key]}</TableCell>
                              ))}
                              <TableCell className="text-center font-semibold tabular-nums">
                                {row.ACTIVE + row.INACTIVE + row.ALUMNI + row.LEFT}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>

                <Card className="lg:col-span-2">
                  <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                    <CardTitle>Recent Payments</CardTitle>
                    <CardDescription>Latest posted receipts.</CardDescription>
                  </CardHeader>
                  <CardContent className="px-3.5 pb-4 sm:px-5">
                    {recentPayments.loading ? <LoadingSkeleton rows={2} /> : recentPayments.errorMsg ? (
                      <ErrorBanner title="Unable to load recent payments" message={recentPayments.errorMsg} onRetry={recentPayments.reload} />
                    ) : recentPaymentRows.length === 0 ? (
                      <p className="text-sm text-fk-muted">No posted payments yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {recentPaymentRows.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-3 rounded-lg border border-fk-border px-3 py-2 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-fk-ink">
                                {p.studentName || p.studentId || 'Student'}
                              </p>
                              <p className="font-mono text-[11px] text-fk-muted">
                                {p.paymentDate || p.createdAt || '—'} · {p.paymentMethod || '—'}
                              </p>
                            </div>
                            <span className="shrink-0 font-semibold text-fk-green">
                              {formatINR(p.amountPaidPaise)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          ) : <LoadingSkeleton rows={5} />}

          <div className="hidden lg:flex lg:flex-wrap lg:items-center lg:gap-2 lg:border-t lg:border-fk-border lg:pt-4 ">
            <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-fk-muted ">
              Quick Links
            </span>
            {[
              { label: 'New Admission', href: '/admin/students/new' },
              { label: 'Mark Attendance', href: '/admin/attendance' },
              { label: 'Generate Invoices', href: '/admin/finance' },
              { label: 'New Exam', href: '/admin/examinations' },
              { label: 'Timetable', href: '/admin/timetable' },
              { label: 'Reports', href: '/admin/reports' },
              ...(isSuperAdmin
                ? [
                    { label: 'Users & Admins', href: '/admin/users' },
                    { label: 'Settings', href: '/admin/settings' },
                  ]
                : []),
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex h-8 items-center rounded-lg border border-fk-border bg-fk-surface px-3 text-xs font-medium text-fk-ink transition-colors hover:border-fk-blue hover:bg-fk-blue/10 hover:text-fk-blue-hover      "
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      </PortalRoleGuard>
    </PortalShell>
  );
}
