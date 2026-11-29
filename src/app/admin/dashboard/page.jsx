'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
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
  const parents = useApiList(isAuthorized ? '/api/v1/parents?pageSize=1' : null);
  const users = useApiList(isAuthorized && isSuperAdmin ? '/api/v1/users?pageSize=1' : null);
  const invoices = useApiList(isAuthorized ? '/api/v1/finance/invoices?pageSize=1' : null);
  const payments = useApiList(isAuthorized ? '/api/v1/finance/payments?status=POSTED&pageSize=1' : null);
  const exams = useApiList(isAuthorized ? '/api/v1/examinations?pageSize=1' : null);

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

  const [healthState, setHealthState] = useState({
    loading: true,
    ok: false,
    errorMsg: '',
    data: null,
  });

  const [outboxState, setOutboxState] = useState({
    loading: false,
    errorMsg: '',
    summary: null,
  });

  const [diagnostics, setDiagnostics] = useState(null);
  const [extrasTick, setExtrasTick] = useState(0);

  function loadDashboardExtras() {
    if (!isAuthorized) return;
    setFeeSummary((prev) => ({ ...prev, loading: true, errorMsg: '' }));
    setHealthState((prev) => ({ ...prev, loading: true, errorMsg: '' }));
    if (isSuperAdmin) {
      setOutboxState((prev) => ({ ...prev, loading: true, errorMsg: '' }));
    }
    setExtrasTick((t) => t + 1);
  }

  useEffect(() => {
    if (!isAuthorized) return undefined;
    let cancelled = false;

    const tasks = [
      apiFetch('/api/v1/reports/fees/collection?format=json&status=POSTED&page=1&pageSize=100'),
      apiFetch('/api/v1/reports/fees/outstanding?format=json&page=1&pageSize=100'),
      apiFetch('/api/v1/health'),
      apiFetch('/api/v1/admin/settings'),
      ...(isSuperAdmin ? [apiFetch('/api/v1/admin/audit/outbox')] : []),
    ];

    Promise.allSettled(tasks).then(([colRes, outRes, healthRes, settingsRes, outboxRes]) => {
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

      if (healthRes.status === 'fulfilled') {
        setHealthState({
          loading: false,
          ok: healthRes.value?.data?.status === 'ok',
          errorMsg: '',
          data: healthRes.value?.data ?? null,
        });
      } else {
        setHealthState({
          loading: false,
          ok: false,
          errorMsg: healthRes.reason?.message || 'Database health check failed.',
          data: null,
        });
      }

      if (settingsRes.status === 'fulfilled') {
        setDiagnostics(settingsRes.value?.data?.diagnostics ?? null);
      }

      if (isSuperAdmin && outboxRes) {
        if (outboxRes.status === 'fulfilled') {
          setOutboxState({
            loading: false,
            errorMsg: '',
            summary: outboxRes.value?.data?.summary ?? null,
          });
        } else {
          setOutboxState({
            loading: false,
            errorMsg: outboxRes.reason?.message || 'Unable to load audit outbox status.',
            summary: null,
          });
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isAuthorized, isSuperAdmin, extrasTick]);

  if (sessionLoading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <ErrorBanner
          title="Session check failed"
          message={sessionError || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </main>
    );
  }

  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const listLoading =
    students.loading ||
    activeStudents.loading ||
    teachers.loading ||
    parents.loading ||
    (isSuperAdmin && users.loading) ||
    invoices.loading ||
    payments.loading ||
    exams.loading;

  const listErrors = [
    students.errorMsg && `Students: ${students.errorMsg}`,
    teachers.errorMsg && `Teachers: ${teachers.errorMsg}`,
    parents.errorMsg && `Parents: ${parents.errorMsg}`,
    isSuperAdmin && users.errorMsg && `Users: ${users.errorMsg}`,
    invoices.errorMsg && `Invoices: ${invoices.errorMsg}`,
    payments.errorMsg && `Payments: ${payments.errorMsg}`,
    exams.errorMsg && `Examinations: ${exams.errorMsg}`,
  ].filter(Boolean);

  function retryAllCounts() {
    students.reload();
    activeStudents.reload();
    teachers.reload();
    parents.reload();
    if (isSuperAdmin) users.reload();
    invoices.reload();
    payments.reload();
    exams.reload();
    loadDashboardExtras();
  }

  const pendingOutbox = outboxState.summary?.totalPending ?? 0;
  const failedOutbox = outboxState.summary?.totalFailed ?? 0;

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
        <div className="space-y-3.5 sm:space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeader
              title={isSuperAdmin ? 'Super Admin Dashboard' : 'Admin Dashboard'}
              description={
                isSuperAdmin
                  ? 'Full institutional overview: users, fees, audit outbox, and 8-D1 service health.'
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

          {isSuperAdmin && (pendingOutbox > 0 || failedOutbox > 0) ? (
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              <div>
                <p className="font-semibold">Audit Outbox Attention Required</p>
                <p className="mt-0.5 text-xs opacity-90">
                  {pendingOutbox} pending and {failedOutbox} failed critical events waiting to reconcile into DB_AUDIT.
                </p>
              </div>
              <Link
                href="/admin/audit-logs"
                className="inline-flex h-8 shrink-0 items-center rounded-lg border border-amber-400 bg-white px-3 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
              >
                Review &amp; Reconcile
              </Link>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
            <StatCard
              title="Students"
              value={listLoading ? '—' : students.total}
              subtitle={activeStudents.loading ? 'All statuses' : `${activeStudents.total} active`}
            />
            <StatCard title="Teachers" value={listLoading ? '—' : teachers.total} subtitle="Faculty profiles" />
            <StatCard title="Parents" value={listLoading ? '—' : parents.total} subtitle="Guardian profiles" />
            <StatCard title="Examinations" value={listLoading ? '—' : exams.total} subtitle="Scheduled exams" />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
            <StatCard title="Invoices" value={listLoading ? '—' : invoices.total} subtitle="All generated" />
            <StatCard title="Posted Payments" value={listLoading ? '—' : payments.total} subtitle="Active receipts" />
            {isSuperAdmin ? (
              <StatCard title="Users" value={listLoading ? '—' : users.total} subtitle="Login accounts" />
            ) : (
              <StatCard title="Overdue Invoices" value={feeSummary.loading ? '—' : feeSummary.overdueCount} subtitle="Past due" />
            )}
            <StatCard
              title="Outstanding"
              value={feeSummary.loading ? '—' : formatINR(feeSummary.outstandingPaise)}
              subtitle={`${feeSummary.overdueCount} overdue`}
            />
          </div>

          <div className="grid gap-3.5 sm:gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Fee Ledger Summary</CardTitle>
                <CardDescription>
                  Derived from posted payments and unpaid/partial invoices
                  {feeSummary.truncated ? ' (first 100 entries loaded)' : ''}.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 px-3.5 py-3 sm:space-y-3 sm:px-5 sm:py-4">
                {feeSummary.errorMsg ? (
                  <ErrorBanner
                    title="Could not load fee summary"
                    message={feeSummary.errorMsg}
                    onRetry={loadDashboardExtras}
                  />
                ) : (
                  <div className="space-y-3">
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
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle>Live Service Health</CardTitle>
                  <CardDescription>Real-time probes from /api/v1/health and runtime diagnostics.</CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={loadDashboardExtras} disabled={healthState.loading}>
                  Re-check
                </Button>
              </CardHeader>
              <CardContent className="space-y-2.5 px-3.5 py-3 sm:space-y-3 sm:px-5 sm:py-4">
                {healthState.errorMsg ? (
                  <ErrorBanner title="Health probe error" message={healthState.errorMsg} onRetry={loadDashboardExtras} />
                ) : null}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">D1</span>
                  <Badge variant={healthState.loading ? 'default' : healthState.ok ? 'success' : 'danger'}>
                    {healthState.loading ? 'Checking…' : healthState.ok ? 'Connected' : 'Unavailable'}
                  </Badge>
                  <span className="text-slate-500 dark:text-slate-400">WhatsApp</span>
                  <Badge variant="info">{diagnostics?.whatsappProvider || 'Configured'}</Badge>
                  {isSuperAdmin ? (
                    <>
                      <span className="text-slate-500 dark:text-slate-400">Outbox</span>
                      <Badge variant={failedOutbox > 0 ? 'danger' : pendingOutbox > 0 ? 'warning' : 'success'}>
                        {outboxState.loading ? '…' : `${pendingOutbox} pending · ${failedOutbox} failed`}
                      </Badge>
                    </>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="hidden lg:block">
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>Shortcuts</CardTitle>
              <CardDescription>Common actions for daily administration.</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2 px-3.5 py-3 sm:grid-cols-3 sm:gap-3 sm:px-5 sm:py-4">
              {[
                { label: 'New Admission', href: '/admin/students/new', desc: 'Enroll a student' },
                { label: 'Mark Attendance', href: '/admin/attendance', desc: 'Daily & period registers' },
                { label: 'Generate Invoices', href: '/admin/finance', desc: 'Billing & payments' },
                { label: 'New Exam', href: '/admin/examinations', desc: 'Create & publish exams' },
                { label: 'Timetable', href: '/admin/timetable', desc: 'Slots & calendar' },
                { label: 'Reports', href: '/admin/reports', desc: 'Export CSV reports' },
                ...(isSuperAdmin
                  ? [
                      { label: 'Users & Admins', href: '/admin/users', desc: 'Accounts & roles' },
                      { label: 'Audit Logs', href: '/admin/audit-logs', desc: 'Activity & outbox' },
                      { label: 'Settings', href: '/admin/settings', desc: 'Institute & diagnostics' },
                    ]
                  : []),
              ].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex flex-col gap-0.5 rounded-xl border border-slate-200 bg-white p-3 transition-colors hover:border-blue-400 hover:bg-blue-50/50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-blue-600 dark:hover:bg-blue-950/30"
                >
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.label}</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{item.desc}</span>
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </PortalRoleGuard>
    </PortalShell>
  );
}
