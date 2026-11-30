'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ChartPanel } from '@/components/dashboard/chart-panel';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useApiList } from '@/lib/auth/use-api-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import { hasAnyRole } from '@/lib/portals';
import { cn } from '@/lib/utils';

function FeeBar({ label, valuePaise, maxPaise, tone }) {
  const pct = maxPaise > 0 ? Math.max(2, Math.round((valuePaise / maxPaise) * 100)) : 0;
  const toneClass =
    tone === 'emerald' ? 'bg-emerald-500' : tone === 'rose' ? 'bg-rose-500' : 'bg-slate-400 dark:bg-slate-500';
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
        <span>{label}</span>
        <span className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(valuePaise)}</span>
      </div>
      <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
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
  const invoices = useApiList(isAuthorized ? '/api/v1/finance/invoices?pageSize=1' : null);
  const payments = useApiList(isAuthorized ? '/api/v1/finance/payments?status=POSTED&pageSize=1' : null);
  const exams = useApiList(isAuthorized ? '/api/v1/examinations?pageSize=1' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const attendanceReport = useApiList(
    isAuthorized ? '/api/v1/reports/attendance?format=json&page=1&pageSize=100' : null
  );
  const studentReport = useApiList(
    isAuthorized ? '/api/v1/reports/students?format=json&page=1&pageSize=100' : null
  );
  const collectionReport = useApiList(
    isAuthorized ? '/api/v1/reports/fees/collection?format=json&status=POSTED&page=1&pageSize=100' : null
  );
  const recentPayments = useApiList(
    isAuthorized ? '/api/v1/finance/payments?status=POSTED&pageSize=5' : null
  );

  const [feeSummary, setFeeSummary] = useState({
    loading: true,
    errorMsg: '',
    collectedPaise: 0,
    outstandingPaise: 0,
    invoicedNetPaise: 0,
    overdueCount: 0,
    openInvoiceTotal: 0,
    postedPaymentTotal: 0,
    truncated: false,
  });

  const [extrasTick, setExtrasTick] = useState(0);





  useEffect(() => {
    if (!isAuthorized) return undefined;
    let cancelled = false;

    const tasks = [
      apiFetch('/api/v1/reports/fees/collection?format=json&status=POSTED&page=1&pageSize=100'),
      apiFetch('/api/v1/reports/fees/outstanding?format=json&page=1&pageSize=100'),
    ];

    Promise.allSettled(tasks).then(([colRes, outRes]) => {
      if (cancelled) return;

      if (colRes.status === 'fulfilled' && outRes.status === 'fulfilled') {
        const colPayload = colRes.value;
        const outPayload = outRes.value;
        const colRows = Array.isArray(colPayload?.data) ? colPayload.data : [];
        const outRows = Array.isArray(outPayload?.data) ? outPayload.data : [];

        const collectedPaise =
          typeof colPayload?.meta?.totalCollectedPaise === 'number'
            ? colPayload.meta.totalCollectedPaise
            : typeof colPayload?.summary?.totalCollectedPaise === 'number'
              ? colPayload.summary.totalCollectedPaise
              : colRows
                  .filter((p) => p.status === 'POSTED')
                  .reduce((sum, p) => sum + (Number(p.amountPaidPaise) || 0), 0);

        const unpaidOrPartialRows = outRows.filter((inv) => {
          const outAmt =
            typeof inv.outstandingPaise === 'number'
              ? inv.outstandingPaise
              : inv.status !== 'PAID'
                ? Number(inv.totalAmountPaise) || 0
                : 0;
          return outAmt > 0;
        });

        const hasServerOutstanding =
          typeof outPayload?.meta?.totalOutstandingPaise === 'number' ||
          typeof outPayload?.summary?.totalOutstandingPaise === 'number';
        const hasServerCollected =
          typeof colPayload?.meta?.totalCollectedPaise === 'number' ||
          typeof colPayload?.summary?.totalCollectedPaise === 'number';

        const outstandingPaise =
          typeof outPayload?.meta?.totalOutstandingPaise === 'number'
            ? outPayload.meta.totalOutstandingPaise
            : typeof outPayload?.summary?.totalOutstandingPaise === 'number'
              ? outPayload.summary.totalOutstandingPaise
              : unpaidOrPartialRows.reduce(
                  (sum, inv) =>
                    sum +
                    (typeof inv.outstandingPaise === 'number'
                      ? inv.outstandingPaise
                      : Math.max(0, (Number(inv.netPayablePaise ?? inv.totalAmountPaise) || 0) - (Number(inv.paidPaise) || 0))),
                  0
                );

        const overdueCount = unpaidOrPartialRows.filter((inv) => Boolean(inv.isOverdue)).length;
        const postedPaymentTotal = colPayload?.pagination?.total ?? colRows.length;
        const openInvoiceTotal = outPayload?.pagination?.total ?? outRows.length;

        setFeeSummary({
          loading: false,
          errorMsg: '',
          collectedPaise,
          outstandingPaise,
          invoicedNetPaise: collectedPaise + outstandingPaise,
          overdueCount,
          openInvoiceTotal,
          postedPaymentTotal,
          truncated:
            (!hasServerCollected && postedPaymentTotal > 100) ||
            (!hasServerOutstanding && openInvoiceTotal > 100),
        });
      } else {
        const errMsg =
          (colRes.status === 'rejected' && colRes.reason?.message) ||
          (outRes.status === 'rejected' && outRes.reason?.message) ||
          'Unable to load fee summary.';
        setFeeSummary((prev) => ({ ...prev, loading: false, errorMsg: errMsg }));
      }

    });

    return () => {
      cancelled = true;
    };
  }, [isAuthorized, extrasTick]);

  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const listLoading =
    students.loading ||
    activeStudents.loading ||
    teachers.loading ||
    (!isSuperAdmin && parents.loading) ||
    (isSuperAdmin && users.loading) ||
    invoices.loading ||
    payments.loading ||
    exams.loading;

  const listErrors = [
    students.errorMsg && `Students: ${students.errorMsg}`,
    teachers.errorMsg && `Teachers: ${teachers.errorMsg}`,
    !isSuperAdmin && parents.errorMsg && `Parents: ${parents.errorMsg}`,
    isSuperAdmin && users.errorMsg && `Users: ${users.errorMsg}`,
    invoices.errorMsg && `Invoices: ${invoices.errorMsg}`,
    payments.errorMsg && `Payments: ${payments.errorMsg}`,
    exams.errorMsg && `Examinations: ${exams.errorMsg}`,
  ].filter(Boolean);

  const feeChartData = useMemo(
    () => ({
      labels: ['Collected', 'Outstanding'],
      datasets: [
        {
          data: [feeSummary.collectedPaise, feeSummary.outstandingPaise],
          backgroundColor: ['#10b981', '#f43f5e'],
          borderWidth: 0,
        },
      ],
    }),
    [feeSummary.collectedPaise, feeSummary.outstandingPaise]
  );

  const attendanceChartData = useMemo(() => {
    const rows = Array.isArray(attendanceReport.data) ? attendanceReport.data : [];
    const totals = rows.reduce(
      (acc, r) => {
        acc.present += Number(r.presentCount) || 0;
        acc.absent += Number(r.absentCount) || 0;
        acc.late += Number(r.lateCount) || 0;
        acc.leave += Number(r.leaveCount) || 0;
        return acc;
      },
      { present: 0, absent: 0, late: 0, leave: 0 }
    );
    return {
      labels: ['Present', 'Absent', 'Late', 'Leave'],
      datasets: [
        {
          data: [totals.present, totals.absent, totals.late, totals.leave],
          backgroundColor: ['#10b981', '#f43f5e', '#f59e0b', '#8b5cf6'],
          borderWidth: 0,
        },
      ],
    };
  }, [attendanceReport.data]);

  const monthlyCollectionData = useMemo(() => {
    const rows = Array.isArray(collectionReport.data) ? collectionReport.data : [];
    const buckets = new Map();
    for (const row of rows) {
      const date = row.paymentDate || row.createdAt || '';
      const key = date.slice(0, 7);
      if (!key) continue;
      buckets.set(key, (buckets.get(key) || 0) + (Number(row.amountPaidPaise) || 0));
    }
    const labels = [...buckets.keys()].sort().slice(-6);
    return {
      labels: labels.map((m) => m),
      datasets: [
        {
          label: 'Collected',
          data: labels.map((m) => buckets.get(m)),
          backgroundColor: '#3b82f6',
          borderRadius: 6,
          maxBarThickness: 28,
        },
      ],
    };
  }, [collectionReport.data]);

  const classMatrix = useMemo(() => {
    const classRows = Array.isArray(classes.data) ? classes.data : [];
    const studentRows = Array.isArray(studentReport.data) ? studentReport.data : [];
    const counts = new Map();
    for (const s of studentRows) {
      if (!s.classId) continue;
      const current = counts.get(s.classId) || { ACTIVE: 0, INACTIVE: 0, ALUMNI: 0, LEFT: 0 };
      current[s.lifecycleStatus] = (current[s.lifecycleStatus] || 0) + 1;
      counts.set(s.classId, current);
    }
    return classRows.slice(0, 12).map((c) => ({
      id: c.id,
      name: c.name || c.className || 'Unnamed',
      section: c.section || '',
      ...(counts.get(c.id) || { ACTIVE: 0, INACTIVE: 0, ALUMNI: 0, LEFT: 0 }),
    }));
  }, [classes.data, studentReport.data]);

  const recentPaymentRows = Array.isArray(recentPayments.data) ? recentPayments.data : [];

  function loadDashboardExtras() {
    if (!isAuthorized) return;
    setFeeSummary((prev) => ({ ...prev, loading: true, errorMsg: '' }));
    setExtrasTick((t) => t + 1);
  }

  function retryAllCounts() {
    students.reload();
    activeStudents.reload();
    teachers.reload();
    if (!isSuperAdmin) parents.reload();
    if (isSuperAdmin) users.reload();
    invoices.reload();
    payments.reload();
    exams.reload();
    loadDashboardExtras();
  }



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
      pageTitle={isSuperAdmin ? 'Super Admin Dashboard' : 'Admin Dashboard'}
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
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeader
              title={isSuperAdmin ? 'Super Admin Dashboard' : 'Admin Dashboard'}
              description={
                isSuperAdmin
                  ? 'Full institutional overview: users, fees, attendance, and collections.'
                  : 'Manage students, staff, academics, attendance, and fees.'
              }
              className="mb-0 hidden flex-1 border-b-0 pb-0 sm:flex"
            />
            <Button variant="outline" size="sm" onClick={retryAllCounts} className="h-10 w-full shrink-0 sm:h-8 sm:w-auto">
              Refresh Overview
            </Button>
          </div>

          {listErrors.length > 0 ? (
            <ErrorBanner
              title="Some dashboard metrics failed to load"
              message={listErrors.join(' · ')}
              onRetry={retryAllCounts}
            />
          ) : null}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6">
            <StatCard
              title="Students"
              value={listLoading ? '—' : students.total}
              subtitle={activeStudents.loading ? 'All statuses' : `${activeStudents.total} active`}
            />
            <StatCard title="Teachers" value={listLoading ? '—' : teachers.total} subtitle="Faculty profiles" />
            {isSuperAdmin ? (
              <StatCard title="Users" value={listLoading ? '—' : users.total} subtitle="Login accounts" />
            ) : (
              <StatCard title="Parents" value={listLoading ? '—' : parents.total} subtitle="Guardian profiles" />
            )}
            <StatCard title="Examinations" value={listLoading ? '—' : exams.total} subtitle="Scheduled exams" />
            <StatCard title="Invoices" value={listLoading ? '—' : invoices.total} subtitle="All generated" />
            <StatCard
              title="Outstanding"
              value={feeSummary.loading ? '—' : formatINR(feeSummary.outstandingPaise)}
              subtitle={`${feeSummary.overdueCount} overdue`}
            />
          </div>

          <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <CardTitle>Fee Ledger Summary</CardTitle>
                <CardDescription>
                  Derived from posted payments and unpaid/partial invoices
                  {feeSummary.truncated ? ' (first 100 entries loaded)' : ''}.
                </CardDescription>
              </div>
              <Link
                href="/admin/finance"
                className="hidden text-xs font-medium text-blue-600 hover:underline lg:inline-flex dark:text-blue-400"
              >
                Open Finance Ledger
              </Link>
            </CardHeader>
            <CardContent className="space-y-2.5 px-3.5 py-3 sm:space-y-3 sm:px-5 sm:py-4 lg:space-y-4">
              {feeSummary.errorMsg ? (
                <ErrorBanner
                  title="Could not load fee summary"
                  message={feeSummary.errorMsg}
                  onRetry={loadDashboardExtras}
                />
              ) : (
                <div className="space-y-3 lg:grid lg:grid-cols-12 lg:items-center lg:gap-8 lg:space-y-0">
                  <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 sm:gap-4 sm:p-3 lg:col-span-5 lg:grid-cols-1 lg:gap-3 lg:p-4 dark:border-slate-800 dark:bg-slate-800/40">
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Total Collected
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-emerald-700 sm:text-base lg:text-xl dark:text-emerald-400">
                        {feeSummary.loading ? '—' : formatINR(feeSummary.collectedPaise)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Posted Payments
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-slate-900 sm:text-base lg:text-xl dark:text-slate-100">
                        {listLoading ? '—' : payments.total}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Overdue Invoices
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-rose-700 sm:text-base lg:text-xl dark:text-rose-400">
                        {feeSummary.loading ? '—' : feeSummary.overdueCount}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3 lg:col-span-7">
                    <FeeBar
                      label="Collected"
                      valuePaise={feeSummary.collectedPaise}
                      maxPaise={feeSummary.invoicedNetPaise}
                      tone="emerald"
                    />
                    <FeeBar
                      label="Outstanding"
                      valuePaise={feeSummary.outstandingPaise}
                      maxPaise={feeSummary.invoicedNetPaise}
                      tone="rose"
                    />
                    <FeeBar
                      label="Net Billed"
                      valuePaise={feeSummary.invoicedNetPaise}
                      maxPaise={feeSummary.invoicedNetPaise}
                      tone="slate"
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>



          <div className="grid gap-3.5 sm:gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Fee Overview</CardTitle>
                <CardDescription>Collected vs outstanding</CardDescription>
              </CardHeader>
              <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
                <ChartPanel
                  type="doughnut"
                  data={feeChartData}
                  height={200}
                  ariaLabel="Fee collection overview"
                  options={{
                    cutout: '68%',
                    plugins: {
                      legend: { display: true, position: 'bottom' },
                      tooltip: {
                        callbacks: { label: (ctx) => `${ctx.label}: ${formatINR(ctx.parsed)}` },
                      },
                    },
                  }}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Attendance Mix</CardTitle>
                <CardDescription>Present, absent, late, leave</CardDescription>
              </CardHeader>
              <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
                <ChartPanel
                  type="doughnut"
                  data={attendanceChartData}
                  height={200}
                  ariaLabel="Attendance status mix"
                  options={{
                    cutout: '68%',
                    plugins: { legend: { display: true, position: 'bottom' } },
                  }}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Monthly Collection</CardTitle>
                <CardDescription>Posted payments by month</CardDescription>
              </CardHeader>
              <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
                <ChartPanel
                  type="bar"
                  data={monthlyCollectionData}
                  height={200}
                  ariaLabel="Monthly fee collection"
                  options={{
                    scales: { y: { beginAtZero: true } },
                    plugins: {
                      tooltip: {
                        callbacks: { label: (ctx) => formatINR(ctx.parsed.y || 0) },
                      },
                    },
                  }}
                />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>Class Strength Matrix</CardTitle>
              <CardDescription>Active, inactive, alumni, and left counts by class.</CardDescription>
            </CardHeader>
            <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
              {classMatrix.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">No class data available.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:text-slate-400">
                        <th className="px-2 py-2">Class</th>
                        <th className="px-2 py-2 text-center">Active</th>
                        <th className="px-2 py-2 text-center">Inactive</th>
                        <th className="px-2 py-2 text-center">Alumni</th>
                        <th className="px-2 py-2 text-center">Left</th>
                        <th className="px-2 py-2 text-center">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {classMatrix.map((row) => {
                        const total = row.ACTIVE + row.INACTIVE + row.ALUMNI + row.LEFT;
                        return (
                          <tr key={row.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                            <td className="px-2 py-2 font-medium text-slate-800 dark:text-slate-200">
                              {row.name}
                              {row.section ? ` - ${row.section}` : ''}
                            </td>
                            <td className="px-2 py-2 text-center">
                              <span className="inline-flex min-w-8 justify-center rounded-md bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                {row.ACTIVE}
                              </span>
                            </td>
                            <td className="px-2 py-2 text-center text-slate-600 dark:text-slate-300">{row.INACTIVE}</td>
                            <td className="px-2 py-2 text-center text-slate-600 dark:text-slate-300">{row.ALUMNI}</td>
                            <td className="px-2 py-2 text-center text-slate-600 dark:text-slate-300">{row.LEFT}</td>
                            <td className="px-2 py-2 text-center font-semibold text-slate-900 dark:text-slate-100">{total}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>Recent Payments</CardTitle>
              <CardDescription>Latest posted receipts.</CardDescription>
            </CardHeader>
            <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
              {recentPaymentRows.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">No posted payments yet.</p>
              ) : (
                <div className="space-y-2">
                  {recentPaymentRows.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {p.studentName || p.studentId || 'Student'}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {p.paymentDate || p.createdAt || '—'} · {p.paymentMethod || '—'}
                        </p>
                      </div>
                      <span className="shrink-0 font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatINR(p.amountPaidPaise)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="hidden lg:flex lg:flex-wrap lg:items-center lg:gap-2 lg:border-t lg:border-slate-200 lg:pt-4 dark:lg:border-slate-800">
            <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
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
                className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/40 dark:hover:text-blue-300"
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
