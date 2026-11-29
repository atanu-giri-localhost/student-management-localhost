'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls } from '@/components/layout/list-controls';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { todayIsoDate } from '@/lib/dates/format';
import { formatINR } from '@/lib/money/format';
import { hasAnyRole } from '@/lib/portals';

const REPORT_TABS = [
  { id: 'students', label: 'Students', endpoint: '/api/v1/reports/students', description: 'Student roster with lifecycle, session, and class filters.' },
  { id: 'attendance', label: 'Attendance', endpoint: '/api/v1/reports/attendance', description: 'Daily or period attendance summaries by enrollment.' },
  { id: 'examinations', label: 'Examinations', endpoint: '/api/v1/reports/examinations', description: 'Scheduled and published examinations by session and type.' },
  { id: 'collection', label: 'Fee Collection', endpoint: '/api/v1/reports/fees/collection', description: 'Posted and reversed fee payments by method and date range.' },
  { id: 'outstanding', label: 'Fee Outstanding', endpoint: '/api/v1/reports/fees/outstanding', description: 'Unpaid, partially paid, and overdue fee invoices.' },
];

const LIFECYCLE_STATUSES = ['ACTIVE', 'INACTIVE', 'ALUMNI', 'LEFT'];
const EXAM_TYPES = ['UNIT_TEST', 'MONTHLY_TEST', 'HALF_YEARLY', 'FINAL'];
const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER'];
const MONTHS = [
  { value: '1', label: 'Jan' },
  { value: '2', label: 'Feb' },
  { value: '3', label: 'Mar' },
  { value: '4', label: 'Apr' },
  { value: '5', label: 'May' },
  { value: '6', label: 'Jun' },
  { value: '7', label: 'Jul' },
  { value: '8', label: 'Aug' },
  { value: '9', label: 'Sep' },
  { value: '10', label: 'Oct' },
  { value: '11', label: 'Nov' },
  { value: '12', label: 'Dec' },
];

function buildCsvHref(endpoint, filters) {
  const params = new URLSearchParams();
  params.set('format', 'csv');
  for (const [key, value] of Object.entries(filters)) {
    if (key === 'format') continue;
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      params.set(key, String(value).trim());
    }
  }
  return `${endpoint}?${params.toString()}`;
}

function invoiceStatusVariant(status) {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID') return 'warning';
  if (status === 'UNPAID' || status === 'OVERDUE') return 'danger';
  return 'default';
}

export default function AdminReportsPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);

  const [activeTab, setActiveTab] = useState('students');

  // Reference lookups
  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const students = useApiList(isAuthorized ? '/api/v1/students?pageSize=100' : null);
  const enrollments = useApiList(isAuthorized ? '/api/v1/enrollments?pageSize=100' : null);

  // Per-tab filter states (each includes format: 'json' for paginated preview)
  const [studentFilters, setStudentFilters] = useState({
    format: 'json',
    lifecycleStatus: '',
    academicSessionId: '',
    classId: '',
  });
  const [attendanceFilters, setAttendanceFilters] = useState({
    format: 'json',
    academicSessionId: '',
    classId: '',
    registerType: 'DAILY',
    fromDate: '',
    toDate: '',
  });
  const [examFilters, setExamFilters] = useState({
    format: 'json',
    academicSessionId: '',
    examType: '',
    isPublished: '',
  });
  const [collectionFilters, setCollectionFilters] = useState({
    format: 'json',
    studentId: '',
    status: '',
    paymentMethod: '',
    fromDate: '',
    toDate: '',
  });
  const [outstandingFilters, setOutstandingFilters] = useState({
    format: 'json',
    studentId: '',
    status: '',
    billingYear: '',
    billingMonth: '',
  });

  const studentsReport = usePaginatedList(
    isAuthorized && activeTab === 'students' ? '/api/v1/reports/students' : null,
    { search: true, pageSize: 25, filters: studentFilters }
  );
  const attendanceReport = usePaginatedList(
    isAuthorized && activeTab === 'attendance' ? '/api/v1/reports/attendance' : null,
    { pageSize: 25, filters: attendanceFilters }
  );
  const examsReport = usePaginatedList(
    isAuthorized && activeTab === 'examinations' ? '/api/v1/reports/examinations' : null,
    { pageSize: 25, filters: examFilters }
  );
  const collectionReport = usePaginatedList(
    isAuthorized && activeTab === 'collection' ? '/api/v1/reports/fees/collection' : null,
    { pageSize: 25, filters: collectionFilters }
  );
  const outstandingReport = usePaginatedList(
    isAuthorized && activeTab === 'outstanding' ? '/api/v1/reports/fees/outstanding' : null,
    { pageSize: 25, filters: outstandingFilters }
  );

  const sessionMap = useMemo(() => new Map(sessions.data.map((s) => [s.id, s])), [sessions.data]);
  const classMap = useMemo(() => new Map(classes.data.map((c) => [c.id, c])), [classes.data]);
  const studentMap = useMemo(() => new Map(students.data.map((s) => [s.id, s])), [students.data]);
  const enrollmentMap = useMemo(() => new Map(enrollments.data.map((e) => [e.id, e])), [enrollments.data]);

  const sessionLabel = useCallback((id) => sessionMap.get(id)?.name || (id ? `${id.slice(0, 8)}…` : '—'), [sessionMap]);
  const classLabel = useCallback(
    (id) => {
      if (!id) return '—';
      const c = classMap.get(id);
      return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : `${id.slice(0, 8)}…`;
    },
    [classMap]
  );
  const studentLabel = useCallback(
    (id) => {
      if (!id) return '—';
      const st = studentMap.get(id);
      return st ? `${st.fullName} (${st.admissionNumber})` : `${id.slice(0, 8)}…`;
    },
    [studentMap]
  );
  const enrollmentLabel = useCallback(
    (enrollmentId) => {
      const enr = enrollmentMap.get(enrollmentId);
      if (enr) {
        const st = studentMap.get(enr.studentId);
        if (st) return `${st.fullName} (${st.admissionNumber})`;
      }
      return enrollmentId ? `${enrollmentId.slice(0, 8)}…` : '—';
    },
    [enrollmentMap, studentMap]
  );

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <ErrorBanner
          title="Session check failed"
          message={errorMsg || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </main>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const todayIso = todayIsoDate();

  const currentTabMeta = REPORT_TABS.find((t) => t.id === activeTab) ?? REPORT_TABS[0];
  const reportStateByTab = {
    students: { list: studentsReport, filters: { ...studentFilters, search: studentsReport.searchInput } },
    attendance: { list: attendanceReport, filters: attendanceFilters },
    examinations: { list: examsReport, filters: examFilters },
    collection: { list: collectionReport, filters: collectionFilters },
    outstanding: { list: outstandingReport, filters: outstandingFilters },
  };

  const activeReport = reportStateByTab[activeTab];
  const activeList = activeReport.list;
  const csvDownloadHref = buildCsvHref(currentTabMeta.endpoint, activeReport.filters);

  let contextStat = { title: 'Export Format', value: 'CSV', subtitle: 'Formula-injection safe' };
  if (activeTab === 'students') {
    const activeCount = studentsReport.data.filter((s) => s.lifecycleStatus === 'ACTIVE').length;
    contextStat = { title: 'Active (loaded)', value: studentsReport.loading ? '—' : activeCount, subtitle: 'On current page' };
  } else if (activeTab === 'attendance') {
    const avgPct = attendanceReport.data.length
      ? Math.round(
          (attendanceReport.data.reduce((s, r) => s + (r.attendancePercentage || 0), 0) /
            attendanceReport.data.length) *
            10
        ) / 10
      : 0;
    contextStat = { title: 'Avg Attendance (loaded)', value: attendanceReport.loading ? '—' : `${avgPct}%`, subtitle: `${attendanceFilters.registerType} register` };
  } else if (activeTab === 'examinations') {
    const pubCount = examsReport.data.filter((e) => e.isPublished).length;
    contextStat = { title: 'Published (loaded)', value: examsReport.loading ? '—' : pubCount, subtitle: 'On current page' };
  } else if (activeTab === 'collection') {
    const postedPaise = collectionReport.data
      .filter((p) => p.status === 'POSTED')
      .reduce((s, p) => s + (p.amountPaidPaise || 0), 0);
    contextStat = { title: 'Posted Collected (loaded)', value: collectionReport.loading ? '—' : formatINR(postedPaise), subtitle: 'Excludes reversed' };
  } else if (activeTab === 'outstanding') {
    const outstandingPaise = outstandingReport.data.reduce(
      (s, inv) =>
        s +
        (typeof inv.outstandingPaise === 'number'
          ? inv.outstandingPaise
          : inv.status === 'PAID'
            ? 0
            : inv.totalAmountPaise || 0),
      0
    );
    contextStat = { title: 'Outstanding (loaded)', value: outstandingReport.loading ? '—' : formatINR(outstandingPaise), subtitle: 'Current page total' };
  }

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Reports"
      activePath="/admin/reports"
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
        targetPortalKey="admin"
        targetPortalLabel="Admin"
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-3.5 sm:space-y-6">
          <SectionHeader
            title="Reports & CSV Exports"
            description="Preview live institutional reports with filters and export formula-safe RFC 4180 CSV files."
            action={
              <div className="flex flex-wrap gap-2">
                {isSuperAdmin ? (
                  <Link href="/admin/audit-logs" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                    Audit Logs
                  </Link>
                ) : null}
                <a href={csvDownloadHref} className={buttonVariants({ variant: 'default', size: 'sm' })}>
                  Export CSV
                </a>
              </div>
            }
          />

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
            <StatCard title="Active Report" value={currentTabMeta.label} subtitle="Formula-safe CSV" />
            <StatCard title="Matching Records" value={activeList.loading ? '—' : activeList.total} subtitle="Server total" />
            <StatCard title={contextStat.title} value={contextStat.value} subtitle={contextStat.subtitle} />
          </div>

          <div
            role="tablist"
            aria-label="Report categories"
            className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-700"
          >
            {REPORT_TABS.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveTab(tab.id)}
                  className={
                    isSelected
                      ? 'rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors'
                      : 'rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-600 dark:hover:text-blue-300'
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>{currentTabMeta.label} Report</CardTitle>
                <CardDescription>{currentTabMeta.description}</CardDescription>
              </div>
              <a href={csvDownloadHref} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                Download Filtered CSV
              </a>
            </CardHeader>

            {activeTab === 'students' ? (
              <ListControls
                searchInput={studentsReport.searchInput}
                onSearchChange={studentsReport.setSearchInput}
                searchPlaceholder="Search name or admission #…"
                filters={
                  <div className="flex flex-wrap gap-2">
                    <Select
                      value={studentFilters.lifecycleStatus}
                      onChange={(e) => setStudentFilters((f) => ({ ...f, lifecycleStatus: e.target.value }))}
                      className="h-9 w-full sm:w-36"
                      aria-label="Filter by lifecycle status"
                    >
                      <option value="">All statuses</option>
                      {LIFECYCLE_STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </Select>
                    <Select
                      value={studentFilters.academicSessionId}
                      onChange={(e) => setStudentFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                      className="h-9 w-full sm:w-44"
                      aria-label="Filter by academic session"
                    >
                      <option value="">All sessions</option>
                      {sessions.data.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                      ))}
                    </Select>
                    <Select
                      value={studentFilters.classId}
                      onChange={(e) => setStudentFilters((f) => ({ ...f, classId: e.target.value }))}
                      className="h-9 w-full sm:w-40"
                      aria-label="Filter by class"
                    >
                      <option value="">All classes</option>
                      {classes.data.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                      ))}
                    </Select>
                  </div>
                }
                page={studentsReport.page}
                totalPages={studentsReport.totalPages}
                total={studentsReport.total}
                pageSize={studentsReport.pageSize}
                onPageChange={studentsReport.setPage}
                loading={studentsReport.loading}
              />
            ) : null}

            {activeTab === 'attendance' ? (
              <ListControls
                filters={
                  <div className="flex flex-wrap gap-2">
                    <Select
                      value={attendanceFilters.academicSessionId}
                      onChange={(e) => setAttendanceFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                      className="h-9 w-full sm:w-44"
                      aria-label="Filter attendance by session"
                    >
                      <option value="">Active session (default)</option>
                      {sessions.data.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                      ))}
                    </Select>
                    <Select
                      value={attendanceFilters.classId}
                      onChange={(e) => setAttendanceFilters((f) => ({ ...f, classId: e.target.value }))}
                      className="h-9 w-full sm:w-40"
                      aria-label="Filter attendance by class"
                    >
                      <option value="">All classes</option>
                      {classes.data.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                      ))}
                    </Select>
                    <Select
                      value={attendanceFilters.registerType}
                      onChange={(e) => setAttendanceFilters((f) => ({ ...f, registerType: e.target.value }))}
                      className="h-9 w-full sm:w-32"
                      aria-label="Filter attendance by register type"
                    >
                      <option value="DAILY">DAILY</option>
                      <option value="PERIOD">PERIOD</option>
                    </Select>
                    <Input
                      type="date"
                      value={attendanceFilters.fromDate}
                      onChange={(e) => setAttendanceFilters((f) => ({ ...f, fromDate: e.target.value }))}
                      aria-label="Attendance from date"
                      className="h-9 w-36"
                    />
                    <Input
                      type="date"
                      value={attendanceFilters.toDate}
                      onChange={(e) => setAttendanceFilters((f) => ({ ...f, toDate: e.target.value }))}
                      aria-label="Attendance to date"
                      className="h-9 w-36"
                    />
                  </div>
                }
                page={attendanceReport.page}
                totalPages={attendanceReport.totalPages}
                total={attendanceReport.total}
                pageSize={attendanceReport.pageSize}
                onPageChange={attendanceReport.setPage}
                loading={attendanceReport.loading}
              />
            ) : null}

            {activeTab === 'examinations' ? (
              <ListControls
                filters={
                  <div className="flex flex-wrap gap-2">
                    <Select
                      value={examFilters.academicSessionId}
                      onChange={(e) => setExamFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                      className="h-9 w-full sm:w-44"
                      aria-label="Filter exams by session"
                    >
                      <option value="">All sessions</option>
                      {sessions.data.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                      ))}
                    </Select>
                    <Select
                      value={examFilters.examType}
                      onChange={(e) => setExamFilters((f) => ({ ...f, examType: e.target.value }))}
                      className="h-9 w-full sm:w-40"
                      aria-label="Filter exams by type"
                    >
                      <option value="">All types</option>
                      {EXAM_TYPES.map((t) => (
                        <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
                      ))}
                    </Select>
                    <Select
                      value={examFilters.isPublished}
                      onChange={(e) => setExamFilters((f) => ({ ...f, isPublished: e.target.value }))}
                      className="h-9 w-full sm:w-36"
                      aria-label="Filter exams by publish status"
                    >
                      <option value="">All states</option>
                      <option value="true">Published</option>
                      <option value="false">Draft</option>
                    </Select>
                  </div>
                }
                page={examsReport.page}
                totalPages={examsReport.totalPages}
                total={examsReport.total}
                pageSize={examsReport.pageSize}
                onPageChange={examsReport.setPage}
                loading={examsReport.loading}
              />
            ) : null}

            {activeTab === 'collection' ? (
              <ListControls
                filters={
                  <div className="flex flex-wrap gap-2">
                    <Select
                      value={collectionFilters.studentId}
                      onChange={(e) => setCollectionFilters((f) => ({ ...f, studentId: e.target.value }))}
                      className="h-9 w-full sm:w-48"
                      aria-label="Filter collections by student"
                    >
                      <option value="">All students</option>
                      {students.data.map((st) => (
                        <option key={st.id} value={st.id}>{st.fullName} ({st.admissionNumber})</option>
                      ))}
                    </Select>
                    <Select
                      value={collectionFilters.status}
                      onChange={(e) => setCollectionFilters((f) => ({ ...f, status: e.target.value }))}
                      className="h-9 w-full sm:w-36"
                      aria-label="Filter collections by status"
                    >
                      <option value="">All statuses</option>
                      <option value="POSTED">POSTED</option>
                      <option value="REVERSED">REVERSED</option>
                    </Select>
                    <Select
                      value={collectionFilters.paymentMethod}
                      onChange={(e) => setCollectionFilters((f) => ({ ...f, paymentMethod: e.target.value }))}
                      className="h-9 w-full sm:w-40"
                      aria-label="Filter collections by payment method"
                    >
                      <option value="">All methods</option>
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>{m.replace(/_/g, ' ')}</option>
                      ))}
                    </Select>
                    <Input
                      type="date"
                      value={collectionFilters.fromDate}
                      onChange={(e) => setCollectionFilters((f) => ({ ...f, fromDate: e.target.value }))}
                      aria-label="Collection from date"
                      className="h-9 w-36"
                    />
                    <Input
                      type="date"
                      value={collectionFilters.toDate}
                      onChange={(e) => setCollectionFilters((f) => ({ ...f, toDate: e.target.value }))}
                      aria-label="Collection to date"
                      className="h-9 w-36"
                    />
                  </div>
                }
                page={collectionReport.page}
                totalPages={collectionReport.totalPages}
                total={collectionReport.total}
                pageSize={collectionReport.pageSize}
                onPageChange={collectionReport.setPage}
                loading={collectionReport.loading}
              />
            ) : null}

            {activeTab === 'outstanding' ? (
              <ListControls
                filters={
                  <div className="flex flex-wrap gap-2">
                    <Select
                      value={outstandingFilters.studentId}
                      onChange={(e) => setOutstandingFilters((f) => ({ ...f, studentId: e.target.value }))}
                      className="h-9 w-full sm:w-48"
                      aria-label="Filter outstanding fees by student"
                    >
                      <option value="">All students</option>
                      {students.data.map((st) => (
                        <option key={st.id} value={st.id}>{st.fullName} ({st.admissionNumber})</option>
                      ))}
                    </Select>
                    <Select
                      value={outstandingFilters.status}
                      onChange={(e) => setOutstandingFilters((f) => ({ ...f, status: e.target.value }))}
                      className="h-9 w-full sm:w-40"
                      aria-label="Filter outstanding fees by status"
                    >
                      <option value="">Open balances (default)</option>
                      <option value="UNPAID">UNPAID</option>
                      <option value="PARTIALLY_PAID">PARTIALLY PAID</option>
                      <option value="PAID">PAID</option>
                    </Select>
                    <Select
                      value={outstandingFilters.billingMonth}
                      onChange={(e) => setOutstandingFilters((f) => ({ ...f, billingMonth: e.target.value }))}
                      className="h-9 w-full sm:w-32"
                      aria-label="Filter outstanding fees by billing month"
                    >
                      <option value="">All months</option>
                      {MONTHS.map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </Select>
                    <Input
                      type="number"
                      min="2000"
                      max="2100"
                      value={outstandingFilters.billingYear}
                      onChange={(e) => setOutstandingFilters((f) => ({ ...f, billingYear: e.target.value }))}
                      placeholder="Year"
                      aria-label="Filter outstanding fees by billing year"
                      className="h-9 w-24"
                    />
                  </div>
                }
                page={outstandingReport.page}
                totalPages={outstandingReport.totalPages}
                total={outstandingReport.total}
                pageSize={outstandingReport.pageSize}
                onPageChange={outstandingReport.setPage}
                loading={outstandingReport.loading}
              />
            ) : null}

            <CardContent className="p-0">
              {activeList.loading ? (
                <div className="p-4"><LoadingSkeleton rows={5} /></div>
              ) : activeList.errorMsg ? (
                <div className="p-4">
                  <ErrorBanner
                    title="Could not load report data"
                    message={activeList.errorMsg}
                    onRetry={activeList.reload}
                  />
                </div>
              ) : activeList.data.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title="No matching records"
                    description="Adjust the filters above or export an empty header-only CSV."
                  />
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  {activeTab === 'students' ? (
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Admission #</th>
                          <th className="px-4 py-3">Full Name</th>
                          <th className="px-4 py-3">Class</th>
                          <th className="px-4 py-3">Roll #</th>
                          <th className="px-4 py-3">Contact Phone</th>
                          <th className="px-4 py-3">Admission Date</th>
                          <th className="px-4 py-3">Lifecycle</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {studentsReport.data.map((st) => (
                          <tr key={st.id}>
                            <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">{st.admissionNumber}</td>
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{st.fullName}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{classLabel(st.classId)}</td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{st.rollNumber || '—'}</td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{st.contactPhone || '—'}</td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{st.admissionDate || '—'}</td>
                            <td className="px-4 py-3">
                              <Badge variant={st.lifecycleStatus === 'ACTIVE' ? 'success' : st.lifecycleStatus === 'LEFT' ? 'danger' : 'default'}>
                                {st.lifecycleStatus}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}

                  {activeTab === 'attendance' ? (
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Student / Enrollment</th>
                          <th className="px-4 py-3">Total</th>
                          <th className="px-4 py-3">Present</th>
                          <th className="px-4 py-3">Absent</th>
                          <th className="px-4 py-3">Late</th>
                          <th className="px-4 py-3">Leave</th>
                          <th className="px-4 py-3">Attendance %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {attendanceReport.data.map((row) => (
                          <tr key={row.enrollmentId}>
                            <td className="px-4 py-3 text-slate-900 dark:text-slate-100">
                              {enrollmentLabel(row.enrollmentId)}
                            </td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{row.totalRecords}</td>
                            <td className="px-4 py-3 text-emerald-700 dark:text-emerald-400">{row.presentCount}</td>
                            <td className="px-4 py-3 text-rose-700 dark:text-rose-400">{row.absentCount}</td>
                            <td className="px-4 py-3 text-amber-700 dark:text-amber-400">{row.lateCount}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{row.leaveCount}</td>
                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">{row.attendancePercentage}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}

                  {activeTab === 'examinations' ? (
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Exam Name</th>
                          <th className="px-4 py-3">Type</th>
                          <th className="px-4 py-3">Session</th>
                          <th className="px-4 py-3">Start Date</th>
                          <th className="px-4 py-3">End Date</th>
                          <th className="px-4 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {examsReport.data.map((ex) => (
                          <tr key={ex.id}>
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{ex.name}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{ex.examType}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{sessionLabel(ex.academicSessionId)}</td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{ex.startDate}</td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{ex.endDate}</td>
                            <td className="px-4 py-3">
                              <Badge variant={ex.isPublished ? 'success' : 'warning'}>
                                {ex.isPublished ? 'PUBLISHED' : 'DRAFT'}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}

                  {activeTab === 'collection' ? (
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Student</th>
                          <th className="px-4 py-3">Amount</th>
                          <th className="px-4 py-3">Method</th>
                          <th className="px-4 py-3">Reference</th>
                          <th className="px-4 py-3">Payment Date</th>
                          <th className="px-4 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {collectionReport.data.map((p) => (
                          <tr key={p.id}>
                            <td className="px-4 py-3 text-slate-900 dark:text-slate-100">{studentLabel(p.studentId)}</td>
                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">{formatINR(p.amountPaidPaise)}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{p.paymentMethod}</td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{p.transactionReference || '—'}</td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{p.paymentDate || '—'}</td>
                            <td className="px-4 py-3">
                              <Badge variant={p.status === 'POSTED' ? 'success' : 'danger'}>{p.status}</Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}

                  {activeTab === 'outstanding' ? (
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Invoice #</th>
                          <th className="px-4 py-3">Student</th>
                          <th className="px-4 py-3">Period / Type</th>
                          <th className="px-4 py-3">Net Payable</th>
                          <th className="px-4 py-3">Paid</th>
                          <th className="px-4 py-3">Outstanding</th>
                          <th className="px-4 py-3">Due Date</th>
                          <th className="px-4 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {outstandingReport.data.map((inv) => {
                          const netPayable = typeof inv.netPayablePaise === 'number' ? inv.netPayablePaise : inv.totalAmountPaise;
                          const paid = typeof inv.paidPaise === 'number' ? inv.paidPaise : 0;
                          const outstanding =
                            typeof inv.outstandingPaise === 'number'
                              ? inv.outstandingPaise
                              : inv.status === 'PAID'
                                ? 0
                                : Math.max(0, netPayable - paid);
                          const overdue =
                            typeof inv.isOverdue === 'boolean'
                              ? inv.isOverdue
                              : outstanding > 0 && Boolean(inv.dueDate) && inv.dueDate < todayIso;
                          return (
                            <tr key={inv.id}>
                              <td className="px-4 py-3 font-mono text-xs text-slate-900 dark:text-slate-100">{inv.invoiceNumber}</td>
                              <td className="px-4 py-3 text-slate-900 dark:text-slate-100">{studentLabel(inv.studentId)}</td>
                              <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                                {String(inv.billingMonth).padStart(2, '0')}/{inv.billingYear} · {inv.invoiceType}
                              </td>
                              <td className="px-4 py-3 text-slate-900 dark:text-slate-100">{formatINR(netPayable)}</td>
                              <td className="px-4 py-3 text-emerald-700 dark:text-emerald-400">{formatINR(paid)}</td>
                              <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">{formatINR(outstanding)}</td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{inv.dueDate || '—'}</td>
                              <td className="px-4 py-3">
                                <div className="flex flex-wrap gap-1">
                                  <Badge variant={invoiceStatusVariant(inv.status)}>{inv.status}</Badge>
                                  {overdue ? <Badge variant="danger">OVERDUE</Badge> : null}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </PortalRoleGuard>
    </PortalShell>
  );
}
