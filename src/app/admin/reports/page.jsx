'use client';

import { useCallback, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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

  const activeSessionId = sessions.data.find((s) => s.isActive)?.id || '';
  const effectiveAttendanceSessionId = attendanceFilters.academicSessionId || activeSessionId;
  const scopedAttendanceQuery =
    effectiveAttendanceSessionId || attendanceFilters.classId
      ? `${effectiveAttendanceSessionId ? `&academicSessionId=${encodeURIComponent(effectiveAttendanceSessionId)}` : ''}${
          attendanceFilters.classId ? `&classId=${encodeURIComponent(attendanceFilters.classId)}` : ''
        }`
      : '';
  const scopedEnrollments = useApiList(
    isAuthorized && activeTab === 'attendance' && scopedAttendanceQuery
      ? `/api/v1/enrollments?pageSize=100${scopedAttendanceQuery}`
      : null
  );
  const scopedAttendanceStudents = useApiList(
    isAuthorized && activeTab === 'attendance' && scopedAttendanceQuery
      ? `/api/v1/students?pageSize=100${scopedAttendanceQuery}`
      : null
  );

  const sessionMap = useMemo(() => new Map(sessions.data.map((s) => [s.id, s])), [sessions.data]);
  const classMap = useMemo(() => new Map(classes.data.map((c) => [c.id, c])), [classes.data]);
  const studentMap = useMemo(() => {
    const map = new Map();
    for (const s of students.data) map.set(s.id, s);
    for (const s of scopedAttendanceStudents.data) map.set(s.id, s);
    for (const s of studentsReport.data) map.set(s.id, s);
    return map;
  }, [students.data, scopedAttendanceStudents.data, studentsReport.data]);
  const enrollmentMap = useMemo(() => {
    const map = new Map();
    for (const e of enrollments.data) map.set(e.id, e);
    for (const e of scopedEnrollments.data) map.set(e.id, e);
    return map;
  }, [enrollments.data, scopedEnrollments.data]);

  const sessionLabel = useCallback(
    (id) => {
      if (!id) return '—';
      const s = sessionMap.get(id);
      if (s?.name) return s.name;
      return sessions.loading ? 'Loading…' : `${id.slice(0, 8)}…`;
    },
    [sessionMap, sessions.loading]
  );
  const classLabel = useCallback(
    (id) => {
      if (!id) return '—';
      const c = classMap.get(id);
      if (c) return `${c.name}${c.section ? ` - ${c.section}` : ''}`;
      return classes.loading ? 'Loading…' : `${id.slice(0, 8)}…`;
    },
    [classMap, classes.loading]
  );
  const studentLabel = useCallback(
    (id) => {
      if (!id) return '—';
      const st = studentMap.get(id);
      if (st) return `${st.fullName} (${st.admissionNumber})`;
      return students.loading ? 'Loading…' : `${id.slice(0, 8)}…`;
    },
    [studentMap, students.loading]
  );
  const enrollmentLabel = useCallback(
    (enrollmentId) => {
      if (!enrollmentId) return '—';
      const enr = enrollmentMap.get(enrollmentId);
      if (enr) {
        const st = studentMap.get(enr.studentId);
        if (st) return `${st.fullName} (${st.admissionNumber})`;
        const cls = enr.classId ? classMap.get(enr.classId) : null;
        if (cls) {
          const clsName = `${cls.name}${cls.section ? ` - ${cls.section}` : ''}`;
          return enr.rollNumber ? `${clsName} · Roll ${enr.rollNumber}` : clsName;
        }
      }
      if (enrollments.loading || scopedEnrollments.loading || students.loading || scopedAttendanceStudents.loading) {
        return 'Loading…';
      }
      return `${enrollmentId.slice(0, 8)}…`;
    },
    [
      enrollmentMap,
      studentMap,
      classMap,
      enrollments.loading,
      scopedEnrollments.loading,
      students.loading,
      scopedAttendanceStudents.loading,
    ]
  );

  if (loading) {
    return (
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={4} />
      </PageContainer>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner
          title="Session check failed"
          message={errorMsg || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </PageContainer>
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
  void contextStat;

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
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <div className="flex justify-end">
            <a href={csvDownloadHref} className={buttonVariants({ variant: 'default', size: 'sm' })}>
              Export CSV
            </a>
          </div>

          <div
            role="tablist"
            aria-label="Report categories"
            className="flex flex-wrap gap-2 border-b border-fk-border pb-3"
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
                      ? 'rounded-lg bg-fk-blue px-3.5 py-2 text-xs font-semibold text-white transition-colors'
                      : 'rounded-lg border border-fk-border bg-fk-surface px-3.5 py-2 text-xs font-medium text-fk-ink transition-colors hover:border-fk-blue hover:text-fk-blue-hover'
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <Card>
            <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div className="min-w-0">
                <CardTitle>{currentTabMeta.label} Report</CardTitle>
                <CardDescription className="text-xs sm:text-sm">{currentTabMeta.description}</CardDescription>
              </div>
              <a href={csvDownloadHref} className={buttonVariants({ variant: 'outline', size: 'sm', className: 'shrink-0 self-start sm:self-auto' })}>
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
                showPagination={false}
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
                showPagination={false}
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
                showPagination={false}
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
                showPagination={false}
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
                showPagination={false}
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
                    variant="plain"
                    title="No matching records"
                    description="Adjust the filters above or export an empty header-only CSV."
                  />
                </div>
              ) : (
                <>
                  {activeTab === 'students' ? (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Admission #</TableHead>
                          <TableHead>Full Name</TableHead>
                          <TableHead>Class</TableHead>
                          <TableHead>Roll #</TableHead>
                          <TableHead>Contact Phone</TableHead>
                          <TableHead>Admission Date</TableHead>
                          <TableHead>Lifecycle</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {studentsReport.data.map((st, i) => (
                          <TableRow key={st.id}>
                            <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                              {(studentsReport.page - 1) * studentsReport.pageSize + i + 1}
                            </TableCell>
                            <TableCell className="font-mono text-xs">{st.admissionNumber}</TableCell>
                            <TableCell className="font-medium text-fk-ink">{st.fullName}</TableCell>
                            <TableCell>{classLabel(st.classId)}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted tabular-nums">{st.rollNumber || '—'}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted">{st.contactPhone || '—'}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted">{st.admissionDate || '—'}</TableCell>
                            <TableCell>
                              <Badge variant={st.lifecycleStatus === 'ACTIVE' ? 'success' : st.lifecycleStatus === 'LEFT' ? 'danger' : 'default'}>
                                {st.lifecycleStatus}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : null}

                  {activeTab === 'attendance' ? (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Student / Enrollment</TableHead>
                          <TableHead className="lg:text-right">Total</TableHead>
                          <TableHead className="lg:text-right">Present</TableHead>
                          <TableHead className="lg:text-right">Absent</TableHead>
                          <TableHead className="lg:text-right">Late</TableHead>
                          <TableHead className="lg:text-right">Leave</TableHead>
                          <TableHead className="lg:text-right">Attendance %</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {attendanceReport.data.map((row, i) => (
                          <TableRow key={row.enrollmentId}>
                            <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                              {(attendanceReport.page - 1) * attendanceReport.pageSize + i + 1}
                            </TableCell>
                            <TableCell className="text-fk-ink">
                              {enrollmentLabel(row.enrollmentId)}
                            </TableCell>
                            <TableCell className="lg:text-right tabular-nums">{row.totalRecords}</TableCell>
                            <TableCell className="lg:text-right tabular-nums">
                              <span className="text-fk-green">{row.presentCount}</span>
                            </TableCell>
                            <TableCell className="lg:text-right tabular-nums">
                              <span className="text-fk-danger">{row.absentCount}</span>
                            </TableCell>
                            <TableCell className="lg:text-right tabular-nums">
                              <span className="text-fk-gold">{row.lateCount}</span>
                            </TableCell>
                            <TableCell className="lg:text-right tabular-nums">{row.leaveCount}</TableCell>
                            <TableCell className="font-semibold text-fk-ink lg:text-right tabular-nums">{row.attendancePercentage}%</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : null}

                  {activeTab === 'examinations' ? (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Exam Name</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Session</TableHead>
                          <TableHead>Start Date</TableHead>
                          <TableHead>End Date</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {examsReport.data.map((ex, i) => (
                          <TableRow key={ex.id}>
                            <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                              {(examsReport.page - 1) * examsReport.pageSize + i + 1}
                            </TableCell>
                            <TableCell className="font-medium text-fk-ink">{ex.name}</TableCell>
                            <TableCell>{ex.examType}</TableCell>
                            <TableCell>{sessionLabel(ex.academicSessionId)}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted">{ex.startDate}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted">{ex.endDate}</TableCell>
                            <TableCell>
                              <Badge variant={ex.isPublished ? 'success' : 'warning'}>
                                {ex.isPublished ? 'PUBLISHED' : 'DRAFT'}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : null}

                  {activeTab === 'collection' ? (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Student</TableHead>
                          <TableHead className="lg:text-right">Amount</TableHead>
                          <TableHead>Method</TableHead>
                          <TableHead>Reference</TableHead>
                          <TableHead>Payment Date</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {collectionReport.data.map((p, i) => (
                          <TableRow key={p.id}>
                            <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                              {(collectionReport.page - 1) * collectionReport.pageSize + i + 1}
                            </TableCell>
                            <TableCell className="text-fk-ink">{studentLabel(p.studentId)}</TableCell>
                            <TableCell className="font-semibold text-fk-ink lg:text-right tabular-nums">{formatINR(p.amountPaidPaise)}</TableCell>
                            <TableCell>{p.paymentMethod}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted">{p.transactionReference || '—'}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted">{p.paymentDate || '—'}</TableCell>
                            <TableCell>
                              <Badge variant={p.status === 'POSTED' ? 'success' : 'danger'}>{p.status}</Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : null}

                  {activeTab === 'outstanding' ? (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Invoice #</TableHead>
                          <TableHead>Student</TableHead>
                          <TableHead>Period / Type</TableHead>
                          <TableHead className="lg:text-right">Net Payable</TableHead>
                          <TableHead className="lg:text-right">Paid</TableHead>
                          <TableHead className="lg:text-right">Outstanding</TableHead>
                          <TableHead>Due Date</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {outstandingReport.data.map((inv, i) => {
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
                            <TableRow key={inv.id}>
                              <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                                {(outstandingReport.page - 1) * outstandingReport.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-fk-ink">{inv.invoiceNumber}</TableCell>
                              <TableCell className="text-fk-ink">{studentLabel(inv.studentId)}</TableCell>
                              <TableCell className="text-xs text-fk-muted">
                                {String(inv.billingMonth).padStart(2, '0')}/{inv.billingYear} · {inv.invoiceType}
                              </TableCell>
                              <TableCell className="text-fk-ink lg:text-right tabular-nums">{formatINR(netPayable)}</TableCell>
                              <TableCell className="lg:text-right tabular-nums">
                                <span className="text-fk-green">{formatINR(paid)}</span>
                              </TableCell>
                              <TableCell className="font-semibold text-fk-ink lg:text-right tabular-nums">{formatINR(outstanding)}</TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted">{inv.dueDate || '—'}</TableCell>
                              <TableCell>
                                <div className="flex flex-wrap gap-1">
                                  <Badge variant={invoiceStatusVariant(inv.status)}>{inv.status}</Badge>
                                  {overdue ? <Badge variant="danger">OVERDUE</Badge> : null}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  ) : null}
                </>
              )}
            </CardContent>
            <div className="border-t border-fk-border px-4 py-3 lg:px-5">
              <ListPagination
                page={activeList.page}
                totalPages={activeList.totalPages}
                total={activeList.total}
                pageSize={activeList.pageSize}
                onPageChange={activeList.setPage}
                loading={activeList.loading}
              />
            </div>
          </Card>
        </div>
      </PortalRoleGuard>
    </PortalShell>
  );
}
