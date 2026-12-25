'use client';

import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalTabs } from '@/components/layout/portal-tabs';
import { Badge } from '@/components/ui/badge';
import { Button, SECONDARY_ACTION_CLASS } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const DailyRegister = lazy(() =>
  import('@/components/attendance/daily-register').then((m) => ({ default: m.DailyRegister }))
);
const PeriodRegister = lazy(() =>
  import('@/components/attendance/period-register').then((m) => ({ default: m.PeriodRegister }))
);

const TABS = [
  { key: 'daily', label: 'Daily Registers' },
  { key: 'period', label: 'Period Registers' },
  { key: 'summary', label: 'Attendance Summary' },
  { key: 'corrections', label: 'Audit Corrections' },
];

const VALID_TABS = new Set(['daily', 'period', 'summary', 'corrections']);

const STATUS_BADGE_VARIANT = {
  PRESENT: 'success',
  ABSENT: 'danger',
  LATE: 'warning',
  LEAVE: 'info',
};

const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function buildRosterStudents(enrollments, students) {
  const studentById = new Map(students.map((s) => [s.id, s]));
  return enrollments
    .map((enr) => {
      const st = studentById.get(enr.studentId);
      return {
        id: enr.id,
        studentId: enr.studentId,
        roll: enr.rollNumber ?? st?.rollNumber ?? '—',
        name: st?.fullName || enr.studentId,
        admissionNumber: st?.admissionNumber || '',
        photoUrl: st?.photoFileId ? `/api/v1/files/${st.photoFileId}` : null,
      };
    })
    .sort((a, b) => {
      const ra = String(a.roll || '');
      const rb = String(b.roll || '');
      return ra.localeCompare(rb, undefined, { numeric: true }) || a.name.localeCompare(b.name);
    });
}

function AdminAttendanceContent() {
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

  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams?.get('tab');
  const activeTab = rawTab && VALID_TABS.has(rawTab) ? rawTab : 'daily';
  const { toast, showToast, clearToast } = useToastState();

  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const subjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);

  const defaultSessionId =
    sessions.data.find((s) => s.isActive)?.id || sessions.data[0]?.id || '';

  // Tab 1: Daily Registers state
  const [dailySessionId, setDailySessionId] = useState(null);
  const [dailyClassFilter, setDailyClassFilter] = useState('');
  const [dailyFromDate, setDailyFromDate] = useState('');
  const [dailyToDate, setDailyToDate] = useState('');
  const [dailyLockFilter, setDailyLockFilter] = useState('');

  const effectiveDailySessionId = dailySessionId === null ? defaultSessionId : dailySessionId;
  const dailyDateError =
    dailyFromDate && dailyToDate && dailyToDate < dailyFromDate
      ? 'To date must be on or after From date.'
      : '';
  const dailyActiveFilterCount =
    (dailySessionId !== null && dailySessionId !== defaultSessionId ? 1 : 0) +
    (dailyClassFilter ? 1 : 0) +
    (dailyFromDate ? 1 : 0) +
    (dailyToDate ? 1 : 0) +
    (dailyLockFilter ? 1 : 0);

  const clearDailyFilters = () => {
    setDailySessionId(null);
    setDailyClassFilter('');
    setDailyFromDate('');
    setDailyToDate('');
    setDailyLockFilter('');
  };

  const dailyFilters = useMemo(
    () => ({
      academicSessionId: effectiveDailySessionId,
      classId: dailyClassFilter,
      fromDate: dailyFromDate,
      toDate: !dailyDateError ? dailyToDate : '',
      isLocked: dailyLockFilter,
    }),
    [effectiveDailySessionId, dailyClassFilter, dailyFromDate, dailyToDate, dailyDateError, dailyLockFilter]
  );

  const dailyRegisters = usePaginatedList(
    isAuthorized && !dailyDateError ? '/api/v1/attendance/daily/registers' : null,
    { pageSize: 25, filters: dailyFilters }
  );

  const [createDailyOpen, setCreateDailyOpen] = useState(false);
  const [activeDailyRegister, setActiveDailyRegister] = useState(null);
  const [dailyDetailLoading, setDailyDetailLoading] = useState(false);
  const [dailySaving, setDailySaving] = useState(false);
  const [dailyLockBusyId, setDailyLockBusyId] = useState('');

  // Tab 2: Period Registers state
  const [periodSessionId, setPeriodSessionId] = useState(null);
  const [periodClassFilter, setPeriodClassFilter] = useState('');
  const [periodSubjectFilter, setPeriodSubjectFilter] = useState('');
  const [periodFromDate, setPeriodFromDate] = useState('');
  const [periodToDate, setPeriodToDate] = useState('');
  const [periodLockFilter, setPeriodLockFilter] = useState('');

  const effectivePeriodSessionId = periodSessionId === null ? defaultSessionId : periodSessionId;
  const periodDateError =
    periodFromDate && periodToDate && periodToDate < periodFromDate
      ? 'To date must be on or after From date.'
      : '';
  const periodActiveFilterCount =
    (periodSessionId !== null && periodSessionId !== defaultSessionId ? 1 : 0) +
    (periodClassFilter ? 1 : 0) +
    (periodSubjectFilter ? 1 : 0) +
    (periodFromDate ? 1 : 0) +
    (periodToDate ? 1 : 0) +
    (periodLockFilter ? 1 : 0);

  const clearPeriodFilters = () => {
    setPeriodSessionId(null);
    setPeriodClassFilter('');
    setPeriodSubjectFilter('');
    setPeriodFromDate('');
    setPeriodToDate('');
    setPeriodLockFilter('');
  };

  const periodFilters = useMemo(
    () => ({
      academicSessionId: effectivePeriodSessionId,
      classId: periodClassFilter,
      subjectId: periodSubjectFilter,
      fromDate: periodFromDate,
      toDate: !periodDateError ? periodToDate : '',
      isLocked: periodLockFilter,
    }),
    [effectivePeriodSessionId, periodClassFilter, periodSubjectFilter, periodFromDate, periodToDate, periodDateError, periodLockFilter]
  );

  const periodRegisters = usePaginatedList(
    isAuthorized && !periodDateError ? '/api/v1/attendance/period/registers' : null,
    { pageSize: 25, filters: periodFilters }
  );

  const [createPeriodOpen, setCreatePeriodOpen] = useState(false);
  const [activePeriodRegister, setActivePeriodRegister] = useState(null);
  const [periodDetailLoading, setPeriodDetailLoading] = useState(false);
  const [periodSaving, setPeriodSaving] = useState(false);
  const [periodLockBusyId, setPeriodLockBusyId] = useState('');

  // Roster for currently open Daily or Period register
  const dailyDetailRef = useRef(null);

  useEffect(() => {
    if (activeDailyRegister?.id) {
      dailyDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [activeDailyRegister?.id]);

  const openTargetScope =
    activeTab === 'period' && activePeriodRegister
      ? {
          academicSessionId: activePeriodRegister.academicSessionId,
          classId: activePeriodRegister.classId,
        }
      : activeTab === 'daily' && activeDailyRegister
        ? {
            academicSessionId: activeDailyRegister.academicSessionId,
            classId: activeDailyRegister.classId,
          }
        : null;

  const rosterEnrollments = useApiList(
    isAuthorized && openTargetScope
      ? `/api/v1/enrollments?academicSessionId=${openTargetScope.academicSessionId}&classId=${openTargetScope.classId}&enrollmentStatus=ACTIVE&pageSize=100`
      : null
  );
  const rosterStudentsLookup = useApiList(
    isAuthorized && openTargetScope
      ? `/api/v1/students?academicSessionId=${openTargetScope.academicSessionId}&classId=${openTargetScope.classId}&pageSize=100`
      : null
  );

  const rosterStudents = useMemo(
    () => buildRosterStudents(rosterEnrollments.data, rosterStudentsLookup.data),
    [rosterEnrollments.data, rosterStudentsLookup.data]
  );

  // Tab 3: Attendance Summary state (fixes missing academicSessionId 400 error!)
  const [summarySessionId, setSummarySessionId] = useState('');
  const [summaryRegisterType, setSummaryRegisterType] = useState('DAILY');
  const [summaryClassId, setSummaryClassId] = useState('');
  const [summarySubjectId, setSummarySubjectId] = useState('');
  const [summaryFromDate, setSummaryFromDate] = useState('');
  const [summaryToDate, setSummaryToDate] = useState('');

  const effectiveSummarySessionId = summarySessionId || defaultSessionId;
  const summaryDateError =
    summaryFromDate && summaryToDate && summaryToDate < summaryFromDate
      ? 'To date must be on or after From date.'
      : '';
  const summaryActiveFilterCount =
    (summarySessionId && summarySessionId !== defaultSessionId ? 1 : 0) +
    (summaryRegisterType !== 'DAILY' ? 1 : 0) +
    (summaryClassId ? 1 : 0) +
    (summaryRegisterType === 'PERIOD' && summarySubjectId ? 1 : 0) +
    (summaryFromDate ? 1 : 0) +
    (summaryToDate ? 1 : 0);

  const clearSummaryFilters = () => {
    setSummarySessionId('');
    setSummaryRegisterType('DAILY');
    setSummaryClassId('');
    setSummarySubjectId('');
    setSummaryFromDate('');
    setSummaryToDate('');
  };

  const summaryFilters = useMemo(
    () => ({
      academicSessionId: effectiveSummarySessionId,
      registerType: summaryRegisterType,
      classId: summaryClassId,
      subjectId: summaryRegisterType === 'PERIOD' ? summarySubjectId : '',
      fromDate: summaryFromDate,
      toDate: !summaryDateError ? summaryToDate : '',
    }),
    [
      effectiveSummarySessionId,
      summaryRegisterType,
      summaryClassId,
      summarySubjectId,
      summaryFromDate,
      summaryToDate,
      summaryDateError,
    ]
  );

  const summary = usePaginatedList(
    isAuthorized && effectiveSummarySessionId && !summaryDateError ? '/api/v1/attendance/summary' : null,
    { pageSize: 25, filters: summaryFilters }
  );

  const summaryEnrollments = useApiList(
    isAuthorized && effectiveSummarySessionId
      ? `/api/v1/enrollments?academicSessionId=${effectiveSummarySessionId}${
          summaryClassId ? `&classId=${summaryClassId}` : ''
        }&pageSize=100`
      : null
  );
  const summaryStudents = useApiList(
    isAuthorized && effectiveSummarySessionId
      ? `/api/v1/students?academicSessionId=${effectiveSummarySessionId}${
          summaryClassId ? `&classId=${summaryClassId}` : ''
        }&pageSize=100`
      : null
  );

  const enrollmentLabelMap = useMemo(() => {
    const stuMap = new Map();
    for (const s of summaryStudents.data) {
      stuMap.set(s.id, s);
    }
    for (const s of rosterStudentsLookup.data) {
      stuMap.set(s.id, s);
    }
    const map = new Map();
    for (const enr of [...summaryEnrollments.data, ...rosterEnrollments.data]) {
      const st = stuMap.get(enr.studentId);
      if (st) {
        const suffix = enr.rollNumber
          ? ` (Roll ${enr.rollNumber})`
          : st.admissionNumber
            ? ` (${st.admissionNumber})`
            : '';
        map.set(enr.id, `${st.fullName}${suffix}`);
      } else if (!map.has(enr.id)) {
        map.set(enr.id, `${enr.id.slice(0, 8)}…`);
      }
    }
    return map;
  }, [
    summaryEnrollments.data,
    summaryStudents.data,
    rosterEnrollments.data,
    rosterStudentsLookup.data,
  ]);

  // Tab 4: Audit Corrections state
  const [correctionFilters, setCorrectionFilters] = useState({ registerType: '' });
  const corrections = usePaginatedList(
    isAuthorized ? '/api/v1/attendance/corrections' : null,
    { pageSize: 25, filters: correctionFilters }
  );
  const [correctionDialog, setCorrectionDialog] = useState(null); // null | { registerType?, registerId?, recordId?, enrollmentId?, currentStatus? }
  const [registerSyncTick, setRegisterSyncTick] = useState(0);

  const classLabel = (id) => {
    const c = classes.data.find((x) => x.id === id);
    return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : id ? `${id.slice(0, 8)}…` : '—';
  };
  const subjectLabel = (id) => {
    const s = subjects.data.find((x) => x.id === id);
    return s ? `${s.code} — ${s.name}` : id ? `${id.slice(0, 8)}…` : '—';
  };

  async function openDailyRegister(registerId) {
    setDailyDetailLoading(true);
    try {
      const res = await apiFetch(`/api/v1/attendance/daily/registers/${registerId}`);
      setActiveDailyRegister(res?.data ?? null);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not open daily register',
        message: err?.message || 'Unable to load register.',
      });
    } finally {
      setDailyDetailLoading(false);
    }
  }

  async function handleToggleDailyLock(register) {
    if (!register?.id) return;
    setDailyLockBusyId(register.id);
    try {
      const res = await apiFetch(`/api/v1/attendance/daily/registers/${register.id}`, {
        method: 'PATCH',
        body: { isLocked: !register.isLocked },
      });
      const updated = res?.data;
      dailyRegisters.reload();
      if (activeDailyRegister?.id === register.id && updated) {
        setActiveDailyRegister((prev) => (prev ? { ...prev, isLocked: updated.isLocked } : prev));
      }
      showToast({
        variant: 'success',
        title: updated?.isLocked ? 'Daily register locked' : 'Daily register unlocked',
        message: `${classLabel(register.classId)} · ${register.attendanceDate}`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Lock update failed',
        message: err?.message || 'Unable to update lock status.',
      });
    } finally {
      setDailyLockBusyId('');
    }
  }

  async function handleSaveDailyRecords(_statuses, { records }) {
    if (!activeDailyRegister?.id) return;
    if (!records || records.length === 0) {
      showToast({ variant: 'warning', title: 'No marks selected', message: 'Mark at least one student before saving.' });
      return;
    }
    setDailySaving(true);
    try {
      const res = await apiFetch(`/api/v1/attendance/daily/registers/${activeDailyRegister.id}/records`, {
        method: 'PUT',
        body: { records },
      });
      setActiveDailyRegister(res?.data ?? activeDailyRegister);
      dailyRegisters.reload();
      summary.reload();
      showToast({
        variant: 'success',
        title: 'Daily attendance saved',
        message: `Saved ${records.length} student record(s).`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Save failed',
        message: err?.message || 'Unable to save daily attendance.',
      });
      throw err;
    } finally {
      setDailySaving(false);
    }
  }

  async function openPeriodRegister(registerId) {
    setPeriodDetailLoading(true);
    try {
      const res = await apiFetch(`/api/v1/attendance/period/registers/${registerId}`);
      setActivePeriodRegister(res?.data ?? null);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not open period register',
        message: err?.message || 'Unable to load register.',
      });
    } finally {
      setPeriodDetailLoading(false);
    }
  }

  async function handleTogglePeriodLock(register) {
    if (!register?.id) return;
    setPeriodLockBusyId(register.id);
    try {
      const res = await apiFetch(`/api/v1/attendance/period/registers/${register.id}`, {
        method: 'PATCH',
        body: { isLocked: !register.isLocked },
      });
      const updated = res?.data;
      periodRegisters.reload();
      if (activePeriodRegister?.id === register.id && updated) {
        setActivePeriodRegister((prev) => (prev ? { ...prev, isLocked: updated.isLocked } : prev));
      }
      showToast({
        variant: 'success',
        title: updated?.isLocked ? 'Period register locked' : 'Period register unlocked',
        message: `${classLabel(register.classId)} · P${register.periodNumber} · ${register.attendanceDate}`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Lock update failed',
        message: err?.message || 'Unable to update lock status.',
      });
    } finally {
      setPeriodLockBusyId('');
    }
  }

  async function handleSavePeriodRecords(_statuses, { records }) {
    if (!activePeriodRegister?.id) return;
    if (!records || records.length === 0) {
      showToast({ variant: 'warning', title: 'No marks selected', message: 'Mark at least one student before saving.' });
      return;
    }
    setPeriodSaving(true);
    try {
      const res = await apiFetch(`/api/v1/attendance/period/registers/${activePeriodRegister.id}/records`, {
        method: 'PUT',
        body: { records },
      });
      setActivePeriodRegister(res?.data ?? activePeriodRegister);
      periodRegisters.reload();
      summary.reload();
      showToast({
        variant: 'success',
        title: 'Period attendance saved',
        message: `Saved ${records.length} student record(s).`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Save failed',
        message: err?.message || 'Unable to save period attendance.',
      });
      throw err;
    } finally {
      setPeriodSaving(false);
    }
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
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </PageContainer>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Attendance"
      activePath={`/admin/attendance?tab=${activeTab}`}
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
        <div className="space-y-5 lg:space-y-6">
          <PageHeader
            title="Attendance"
            description="Manage daily and period registers, summaries, and correction history."
            actions={
              <Link href="/admin/teacher-attendance" className={SECONDARY_ACTION_CLASS}>
                Teacher Attendance
              </Link>
            }
          />

          <PortalTabs
            tabs={TABS}
            activeKey={activeTab}
            onChange={(nextTab) => router.push(`/admin/attendance?tab=${nextTab}`)}
            ariaLabel="Attendance sections"
            className="lg:hidden"
          />

          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          {/* TAB 1: DAILY REGISTERS */}
          {activeTab === 'daily' ? (
            <div className="space-y-5 lg:space-y-6">
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <CardTitle className="font-serif text-lg font-semibold text-navy">Daily Institutional Registers</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">Official attendance registers used to calculate student attendance percentage.</CardDescription>
                  </div>
                  <Button
                    size="sm"
                    className="shrink-0 max-sm:min-h-[44px]"
                    disabled={!defaultSessionId || classes.data.length === 0}
                    onClick={() => setCreateDailyOpen(true)}
                  >
                    + Create Daily Register
                  </Button>
                </CardHeader>
                <ListControls
                  filters={
                    <>
                      <Select
                        value={effectiveDailySessionId}
                        onChange={(e) => setDailySessionId(e.target.value)}
                        className="w-full sm:h-9 sm:w-44"
                        aria-label="Filter daily registers by session"
                      >
                        <option value="">All sessions</option>
                        {sessions.data.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                        ))}
                      </Select>
                      <Select
                        value={dailyClassFilter}
                        onChange={(e) => setDailyClassFilter(e.target.value)}
                        className="w-full sm:h-9 sm:w-44"
                        aria-label="Filter daily registers by class"
                      >
                        <option value="">All classes</option>
                        {classes.data.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                        ))}
                      </Select>
                      <Select
                        value={dailyLockFilter}
                        onChange={(e) => setDailyLockFilter(e.target.value)}
                        className="w-full sm:h-9 sm:w-36"
                        aria-label="Filter by lock status"
                      >
                        <option value="">All locks</option>
                        <option value="false">Open</option>
                        <option value="true">Locked</option>
                      </Select>
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                        <Input
                          type="date"
                          value={dailyFromDate}
                          onChange={(e) => setDailyFromDate(e.target.value)}
                          placeholder="From date"
                          aria-label="From date"
                          className="w-full sm:h-9 sm:w-40"
                        />
                        <Input
                          type="date"
                          value={dailyToDate}
                          onChange={(e) => setDailyToDate(e.target.value)}
                          placeholder="To date"
                          aria-label="To date"
                          className="w-full sm:h-9 sm:w-40"
                        />
                      </div>
                    </>
                  }
                  activeFilterCount={dailyActiveFilterCount}
                  onClearFilters={clearDailyFilters}
                  showPagination={false}
                />
                <CardContent className="p-0">
                  {dailyDateError ? (
                    <div className="p-4"><ErrorBanner title="Invalid date range" message={dailyDateError} /></div>
                  ) : dailyRegisters.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={4} /></div>
                  ) : dailyRegisters.errorMsg ? (
                    <div className="p-4"><ErrorBanner title="Could not load daily registers" message={dailyRegisters.errorMsg} onRetry={dailyRegisters.reload} /></div>
                  ) : dailyRegisters.data.length === 0 ? (
                    <div className="p-4"><EmptyState variant="plain" title="No daily registers" description="Create a daily register to begin marking roll call." /></div>
                  ) : (
                    <>
                      <div className="hidden lg:block">
                        <Table variant="plain">
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead className="pl-5">Sl No</TableHead>
                              <TableHead>Date</TableHead>
                              <TableHead>Class</TableHead>
                              <TableHead>Status</TableHead>
                              <TableHead className="pr-5 text-right">Actions</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {dailyRegisters.data.map((r, i) => (
                              <TableRow key={r.id}>
                                <TableCell className="whitespace-nowrap pl-5 tabular-nums text-fk-muted">
                                  {(dailyRegisters.page - 1) * dailyRegisters.pageSize + i + 1}
                                </TableCell>
                                <TableCell className="font-mono text-xs">{r.attendanceDate}</TableCell>
                                <TableCell className="font-medium text-fk-ink">{classLabel(r.classId)}</TableCell>
                                <TableCell>
                                  <Badge variant={r.isLocked ? 'warning' : 'success'}>{r.isLocked ? 'LOCKED' : 'OPEN'}</Badge>
                                </TableCell>
                                <TableCell className="pr-5 text-right">
                                  <div className="inline-flex items-center gap-2">
                                    <Button
                                      variant={activeDailyRegister?.id === r.id ? 'default' : 'outline'}
                                      size="sm"
                                      onClick={() => openDailyRegister(r.id)}
                                    >
                                      {activeDailyRegister?.id === r.id ? 'Opened' : 'Open Sheet'}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      disabled={dailyLockBusyId === r.id}
                                      onClick={() => handleToggleDailyLock(r)}
                                    >
                                      {dailyLockBusyId === r.id ? 'Updating…' : r.isLocked ? 'Unlock' : 'Lock'}
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>

                      <div className="space-y-2.5 p-4 lg:hidden">
                        {dailyRegisters.data.map((r) => (
                          <div
                            key={r.id}
                            className="space-y-3 rounded-xl border border-line bg-cream/40 p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-navy">{classLabel(r.classId)}</p>
                                <p className="mt-0.5 font-mono text-xs text-fk-muted">{r.attendanceDate}</p>
                              </div>
                              <Badge variant={r.isLocked ? 'warning' : 'success'}>
                                {r.isLocked ? 'LOCKED' : 'OPEN'}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button
                                variant={activeDailyRegister?.id === r.id ? 'default' : 'outline'}
                                size="sm"
                                className="flex-1 max-sm:min-h-[44px]"
                                onClick={() => openDailyRegister(r.id)}
                              >
                                {activeDailyRegister?.id === r.id ? 'Opened' : 'Open Sheet'}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="max-sm:min-h-[44px]"
                                disabled={dailyLockBusyId === r.id}
                                onClick={() => handleToggleDailyLock(r)}
                              >
                                {dailyLockBusyId === r.id ? 'Updating…' : r.isLocked ? 'Unlock' : 'Lock'}
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </CardContent>
                <div className="border-t border-line px-4 py-3 sm:px-5">
                  <ListPagination
                    page={dailyRegisters.page}
                    totalPages={dailyRegisters.totalPages}
                    total={dailyRegisters.total}
                    pageSize={dailyRegisters.pageSize}
                    onPageChange={dailyRegisters.setPage}
                    loading={dailyRegisters.loading}
                  />
                </div>
              </Card>

              {dailyDetailLoading ? (
                <LoadingSkeleton rows={5} />
              ) : activeDailyRegister ? (
                <Card ref={dailyDetailRef}>
                  <CardHeader className="flex flex-col gap-3 border-b border-line sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <CardTitle className="flex flex-wrap items-center gap-2 font-serif text-lg font-semibold text-navy">
                        Roll Call — {classLabel(activeDailyRegister.classId)} ({activeDailyRegister.attendanceDate})
                        <Badge variant={activeDailyRegister.isLocked ? 'warning' : 'success'}>
                          {activeDailyRegister.isLocked ? 'LOCKED' : 'OPEN'}
                        </Badge>
                      </CardTitle>
                      <CardDescription className="text-xs sm:text-sm">
                        Mark P/A/L/Lv below and click Save Changes. Locked registers require unlocking or Audit Corrections.
                      </CardDescription>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        disabled={dailyLockBusyId === activeDailyRegister.id}
                        onClick={() => handleToggleDailyLock(activeDailyRegister)}
                      >
                        {activeDailyRegister.isLocked ? 'Unlock Register' : 'Lock Register'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        onClick={() => setActiveDailyRegister(null)}
                      >
                        Close
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {activeDailyRegister.isLocked ? (
                      <div className="rounded-xl border border-line bg-cream-2 px-3.5 py-2.5 text-xs text-navy">
                        Register is locked. Direct roll call edits are disabled — use <strong>Audit Corrections</strong> or click <strong>Unlock Register</strong>.
                      </div>
                    ) : null}

                    {rosterEnrollments.loading || rosterStudentsLookup.loading ? (
                      <LoadingSkeleton rows={4} />
                    ) : (
                      <Suspense fallback={<LoadingSkeleton variant="table" rows={6} columns={5} />}>
                        <DailyRegister
                          key={`${activeDailyRegister.id}-${registerSyncTick}-${activeDailyRegister.isLocked ? 'L' : 'O'}`}
                          students={rosterStudents}
                          initialRecords={activeDailyRegister.records || []}
                          disabled={activeDailyRegister.isLocked}
                          saving={dailySaving}
                          onSave={handleSaveDailyRecords}
                        />
                      </Suspense>
                    )}

                    {activeDailyRegister.isLocked && (activeDailyRegister.records || []).length > 0 ? (
                      <div className="space-y-2.5 border-t border-line pt-4">
                        <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">
                          Post-Lock Audit Corrections
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {(activeDailyRegister.records || []).map((rec) => {
                            const st = rosterStudents.find((s) => s.id === rec.enrollmentId);
                            const studentLabel =
                              st?.name ||
                              enrollmentLabelMap.get(rec.enrollmentId) ||
                              `${rec.enrollmentId.slice(0, 8)}…`;
                            return (
                              <Button
                                key={rec.id}
                                variant="outline"
                                size="sm"
                                className="max-sm:min-h-[44px]"
                                onClick={() =>
                                  setCorrectionDialog({
                                    registerType: 'DAILY',
                                    registerId: activeDailyRegister.id,
                                    recordId: rec.id,
                                    studentName: studentLabel,
                                    currentStatus: rec.status,
                                  })
                                }
                              >
                                Correct {studentLabel} ({rec.status})
                              </Button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              ) : null}
            </div>
          ) : null}

          {/* TAB 2: PERIOD REGISTERS */}
          {activeTab === 'period' ? (
            <div className="space-y-5 lg:space-y-6">
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <CardTitle className="font-serif text-lg font-semibold text-navy">Period Attendance Registers</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">Subject and period-level engagement tracking.</CardDescription>
                  </div>
                  <Button
                    size="sm"
                    className="shrink-0 max-sm:min-h-[44px]"
                    disabled={!defaultSessionId || classes.data.length === 0 || subjects.data.length === 0}
                    onClick={() => setCreatePeriodOpen(true)}
                  >
                    + Create Period Register
                  </Button>
                </CardHeader>
                <ListControls
                  filters={
                    <>
                      <Select
                        value={effectivePeriodSessionId}
                        onChange={(e) => setPeriodSessionId(e.target.value)}
                        className="w-full sm:h-9 sm:w-44"
                        aria-label="Filter period registers by session"
                      >
                        <option value="">All sessions</option>
                        {sessions.data.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                        ))}
                      </Select>
                      <Select
                        value={periodClassFilter}
                        onChange={(e) => setPeriodClassFilter(e.target.value)}
                        className="w-full sm:h-9 sm:w-44"
                        aria-label="Filter period registers by class"
                      >
                        <option value="">All classes</option>
                        {classes.data.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                        ))}
                      </Select>
                      <Select
                        value={periodSubjectFilter}
                        onChange={(e) => setPeriodSubjectFilter(e.target.value)}
                        className="w-full sm:h-9 sm:w-44"
                        aria-label="Filter period registers by subject"
                      >
                        <option value="">All subjects</option>
                        {subjects.data.map((sub) => (
                          <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>
                        ))}
                      </Select>
                      <Select
                        value={periodLockFilter}
                        onChange={(e) => setPeriodLockFilter(e.target.value)}
                        className="w-full sm:h-9 sm:w-36"
                        aria-label="Filter by lock status"
                      >
                        <option value="">All locks</option>
                        <option value="false">Open</option>
                        <option value="true">Locked</option>
                      </Select>
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                        <Input
                          type="date"
                          value={periodFromDate}
                          onChange={(e) => setPeriodFromDate(e.target.value)}
                          placeholder="From date"
                          aria-label="From date"
                          className="w-full sm:h-9 sm:w-40"
                        />
                        <Input
                          type="date"
                          value={periodToDate}
                          onChange={(e) => setPeriodToDate(e.target.value)}
                          placeholder="To date"
                          aria-label="To date"
                          className="w-full sm:h-9 sm:w-40"
                        />
                      </div>
                    </>
                  }
                  activeFilterCount={periodActiveFilterCount}
                  onClearFilters={clearPeriodFilters}
                  showPagination={false}
                />
                <CardContent className="p-0">
                  {periodDateError ? (
                    <div className="p-4"><ErrorBanner title="Invalid date range" message={periodDateError} /></div>
                  ) : periodRegisters.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={4} /></div>
                  ) : periodRegisters.errorMsg ? (
                    <div className="p-4"><ErrorBanner title="Could not load period registers" message={periodRegisters.errorMsg} onRetry={periodRegisters.reload} /></div>
                  ) : periodRegisters.data.length === 0 ? (
                    <div className="p-4"><EmptyState variant="plain" title="No period registers" description="Create a period register for a mapped class subject." /></div>
                  ) : (
                    <>
                      <div className="hidden lg:block">
                        <Table variant="plain">
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead className="pl-5">Sl No</TableHead>
                              <TableHead>Date</TableHead>
                              <TableHead>Period</TableHead>
                              <TableHead>Class</TableHead>
                              <TableHead>Subject</TableHead>
                              <TableHead>Status</TableHead>
                              <TableHead className="pr-5 text-right">Actions</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {periodRegisters.data.map((r, i) => (
                              <TableRow key={r.id}>
                                <TableCell className="whitespace-nowrap pl-5 tabular-nums text-fk-muted">
                                  {(periodRegisters.page - 1) * periodRegisters.pageSize + i + 1}
                                </TableCell>
                                <TableCell className="font-mono text-xs">{r.attendanceDate}</TableCell>
                                <TableCell className="font-mono text-xs tabular-nums">P{r.periodNumber}</TableCell>
                                <TableCell className="font-medium text-fk-ink">{classLabel(r.classId)}</TableCell>
                                <TableCell>{subjectLabel(r.subjectId)}</TableCell>
                                <TableCell>
                                  <Badge variant={r.isLocked ? 'warning' : 'success'}>{r.isLocked ? 'LOCKED' : 'OPEN'}</Badge>
                                </TableCell>
                                <TableCell className="pr-5 text-right">
                                  <div className="inline-flex items-center gap-2">
                                    <Button
                                      variant={activePeriodRegister?.id === r.id ? 'default' : 'outline'}
                                      size="sm"
                                      onClick={() => openPeriodRegister(r.id)}
                                    >
                                      {activePeriodRegister?.id === r.id ? 'Opened' : 'Open Sheet'}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      disabled={periodLockBusyId === r.id}
                                      onClick={() => handleTogglePeriodLock(r)}
                                    >
                                      {periodLockBusyId === r.id ? 'Updating…' : r.isLocked ? 'Unlock' : 'Lock'}
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>

                      <div className="space-y-2.5 p-4 lg:hidden">
                        {periodRegisters.data.map((r) => (
                          <div
                            key={r.id}
                            className="space-y-3 rounded-xl border border-line bg-cream/40 p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-navy">
                                  {classLabel(r.classId)} · P{r.periodNumber}
                                </p>
                                <p className="mt-0.5 truncate text-xs text-fk-ink">
                                  {subjectLabel(r.subjectId)}
                                </p>
                                <p className="mt-0.5 font-mono text-xs text-fk-muted">{r.attendanceDate}</p>
                              </div>
                              <Badge variant={r.isLocked ? 'warning' : 'success'}>
                                {r.isLocked ? 'LOCKED' : 'OPEN'}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button
                                variant={activePeriodRegister?.id === r.id ? 'default' : 'outline'}
                                size="sm"
                                className="flex-1 max-sm:min-h-[44px]"
                                onClick={() => openPeriodRegister(r.id)}
                              >
                                {activePeriodRegister?.id === r.id ? 'Opened' : 'Open Sheet'}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="max-sm:min-h-[44px]"
                                disabled={periodLockBusyId === r.id}
                                onClick={() => handleTogglePeriodLock(r)}
                              >
                                {periodLockBusyId === r.id ? 'Updating…' : r.isLocked ? 'Unlock' : 'Lock'}
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </CardContent>
                <div className="border-t border-line px-4 py-3 sm:px-5">
                  <ListPagination
                    page={periodRegisters.page}
                    totalPages={periodRegisters.totalPages}
                    total={periodRegisters.total}
                    pageSize={periodRegisters.pageSize}
                    onPageChange={periodRegisters.setPage}
                    loading={periodRegisters.loading}
                  />
                </div>
              </Card>

              {periodDetailLoading ? (
                <LoadingSkeleton rows={5} />
              ) : activePeriodRegister ? (
                <Card>
                  <CardHeader className="flex flex-col gap-3 border-b border-line sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <CardTitle className="flex flex-wrap items-center gap-2 font-serif text-lg font-semibold text-navy">
                        Roll Call — {classLabel(activePeriodRegister.classId)} · Period {activePeriodRegister.periodNumber}
                        <Badge variant={activePeriodRegister.isLocked ? 'warning' : 'success'}>
                          {activePeriodRegister.isLocked ? 'LOCKED' : 'OPEN'}
                        </Badge>
                      </CardTitle>
                      <CardDescription className="text-xs sm:text-sm">
                        {subjectLabel(activePeriodRegister.subjectId)} · {activePeriodRegister.attendanceDate}
                      </CardDescription>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        disabled={periodLockBusyId === activePeriodRegister.id}
                        onClick={() => handleTogglePeriodLock(activePeriodRegister)}
                      >
                        {activePeriodRegister.isLocked ? 'Unlock Register' : 'Lock Register'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        onClick={() => setActivePeriodRegister(null)}
                      >
                        Close
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {activePeriodRegister.isLocked ? (
                      <div className="rounded-xl border border-line bg-cream-2 px-3.5 py-2.5 text-xs text-navy">
                        Period register is locked. Use Audit Corrections or Unlock Register to modify marks.
                      </div>
                    ) : null}

                    {rosterEnrollments.loading || rosterStudentsLookup.loading ? (
                      <LoadingSkeleton rows={4} />
                    ) : (
                      <Suspense fallback={<LoadingSkeleton variant="table" rows={6} columns={5} />}>
                        <PeriodRegister
                          key={`${activePeriodRegister.id}-${registerSyncTick}-${activePeriodRegister.isLocked ? 'L' : 'O'}`}
                          students={rosterStudents}
                          subjectName={subjectLabel(activePeriodRegister.subjectId)}
                          periodLabel={`${activePeriodRegister.attendanceDate} · Period ${activePeriodRegister.periodNumber}`}
                          initialRecords={activePeriodRegister.records || []}
                          disabled={activePeriodRegister.isLocked}
                          saving={periodSaving}
                          onSave={handleSavePeriodRecords}
                        />
                      </Suspense>
                    )}
                  </CardContent>
                </Card>
              ) : null}
            </div>
          ) : null}

          {/* TAB 3: ATTENDANCE SUMMARY */}
          {activeTab === 'summary' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <CardTitle className="font-serif text-lg font-semibold text-navy">Attendance Summary</CardTitle>
                  <CardDescription className="text-xs sm:text-sm">
                    Session-scoped attendance breakdown: (Present + Late) / Total.
                  </CardDescription>
                </div>
              </CardHeader>
              <ListControls
                filters={
                  <>
                    <Select
                      value={effectiveSummarySessionId}
                      onChange={(e) => setSummarySessionId(e.target.value)}
                      className="w-full sm:h-9 sm:w-44"
                      aria-label="Academic session"
                    >
                      {sessions.data.length === 0 ? <option value="">No sessions</option> : null}
                      {sessions.data.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                      ))}
                    </Select>
                    <Select
                      value={summaryRegisterType}
                      onChange={(e) => setSummaryRegisterType(e.target.value)}
                      className="w-full sm:h-9 sm:w-36"
                      aria-label="Register type"
                    >
                      <option value="DAILY">DAILY</option>
                      <option value="PERIOD">PERIOD</option>
                    </Select>
                    <Select
                      value={summaryClassId}
                      onChange={(e) => setSummaryClassId(e.target.value)}
                      className="w-full sm:h-9 sm:w-44"
                      aria-label="Filter by class"
                    >
                      <option value="">All classes</option>
                      {classes.data.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                      ))}
                    </Select>
                    <Select
                      value={summaryRegisterType === 'PERIOD' ? summarySubjectId : ''}
                      onChange={(e) => setSummarySubjectId(e.target.value)}
                      disabled={summaryRegisterType !== 'PERIOD'}
                      className="w-full sm:h-9 sm:w-44"
                      aria-label="Filter by subject"
                      title={summaryRegisterType !== 'PERIOD' ? 'Select PERIOD register type to filter by subject' : undefined}
                    >
                      <option value="">All subjects</option>
                      {subjects.data.map((sub) => (
                        <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>
                      ))}
                    </Select>
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                      <Input
                        type="date"
                        value={summaryFromDate}
                        onChange={(e) => setSummaryFromDate(e.target.value)}
                        placeholder="From date"
                        aria-label="From date"
                        className="w-full sm:h-9 sm:w-40"
                      />
                      <Input
                        type="date"
                        value={summaryToDate}
                        onChange={(e) => setSummaryToDate(e.target.value)}
                        placeholder="To date"
                        aria-label="To date"
                        className="w-full sm:h-9 sm:w-40"
                      />
                    </div>
                  </>
                }
                activeFilterCount={summaryActiveFilterCount}
                onClearFilters={clearSummaryFilters}
                showPagination={false}
              />
              <CardContent className="p-0">
                {summaryDateError ? (
                  <div className="p-4"><ErrorBanner title="Invalid date range" message={summaryDateError} /></div>
                ) : !effectiveSummarySessionId ? (
                  <div className="p-4"><EmptyState variant="plain" title="No academic session" description="Create or activate an academic session to view attendance summaries." /></div>
                ) : summary.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : summary.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load summary" message={summary.errorMsg} onRetry={summary.reload} /></div>
                ) : summary.data.length === 0 ? (
                  <div className="p-4"><EmptyState variant="plain" title="No attendance data" description="Attendance summaries appear once registers are marked." /></div>
                ) : (
                  <>
                    <div className="hidden lg:block">
                      <Table variant="plain">
                        <TableHeader>
                          <TableRow className="hover:bg-transparent">
                            <TableHead className="pl-5">Sl No</TableHead>
                            <TableHead>Student</TableHead>
                            <TableHead>Present</TableHead>
                            <TableHead>Absent</TableHead>
                            <TableHead>Late</TableHead>
                            <TableHead>Leave</TableHead>
                            <TableHead>Total</TableHead>
                            <TableHead className="pr-5">Percentage</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {summary.data.map((r, i) => (
                            <TableRow key={r.enrollmentId}>
                              <TableCell className="whitespace-nowrap pl-5 tabular-nums text-fk-muted">
                                {(summary.page - 1) * summary.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="font-medium text-fk-ink">
                                {r.studentName || enrollmentLabelMap.get(r.enrollmentId) || `${r.enrollmentId.slice(0, 8)}…`}
                              </TableCell>
                              <TableCell className="tabular-nums text-fk-green">{r.presentCount}</TableCell>
                              <TableCell className="tabular-nums text-fk-danger">{r.absentCount}</TableCell>
                              <TableCell className="tabular-nums text-gold-text">{r.lateCount}</TableCell>
                              <TableCell className="tabular-nums text-navy">{r.leaveCount ?? 0}</TableCell>
                              <TableCell className="tabular-nums">{r.totalRecords ?? 0}</TableCell>
                              <TableCell className="pr-5">
                                <Badge variant={r.attendancePercentage >= 75 ? 'success' : r.attendancePercentage >= 50 ? 'warning' : 'danger'}>
                                  {r.attendancePercentage}%
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>

                    <div className="space-y-2.5 p-4 lg:hidden">
                      {summary.data.map((r) => (
                        <div
                          key={r.enrollmentId}
                          className="space-y-2.5 rounded-xl border border-line bg-cream/40 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 truncate text-sm font-semibold text-navy">
                              {r.studentName || enrollmentLabelMap.get(r.enrollmentId) || `${r.enrollmentId.slice(0, 8)}…`}
                            </p>
                            <Badge variant={r.attendancePercentage >= 75 ? 'success' : r.attendancePercentage >= 50 ? 'warning' : 'danger'}>
                              {r.attendancePercentage}%
                            </Badge>
                          </div>
                          <div className="grid grid-cols-5 gap-1.5 text-center text-xs tabular-nums">
                            <div className="rounded-lg border border-line bg-white px-1.5 py-1.5">
                              <span className="block text-[10px] text-fk-muted">P</span>
                              <span className="font-semibold text-fk-green">{r.presentCount}</span>
                            </div>
                            <div className="rounded-lg border border-line bg-white px-1.5 py-1.5">
                              <span className="block text-[10px] text-fk-muted">A</span>
                              <span className="font-semibold text-fk-danger">{r.absentCount}</span>
                            </div>
                            <div className="rounded-lg border border-line bg-white px-1.5 py-1.5">
                              <span className="block text-[10px] text-fk-muted">L</span>
                              <span className="font-semibold text-gold-text">{r.lateCount}</span>
                            </div>
                            <div className="rounded-lg border border-line bg-white px-1.5 py-1.5">
                              <span className="block text-[10px] text-fk-muted">Lv</span>
                              <span className="font-semibold text-navy">{r.leaveCount ?? 0}</span>
                            </div>
                            <div className="rounded-lg border border-line bg-white px-1.5 py-1.5">
                              <span className="block text-[10px] text-fk-muted">Tot</span>
                              <span className="font-semibold text-fk-ink">{r.totalRecords ?? 0}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
              <div className="border-t border-line px-4 py-3 sm:px-5">
                <ListPagination
                  page={summary.page}
                  totalPages={summary.totalPages}
                  total={summary.total}
                  pageSize={summary.pageSize}
                  onPageChange={summary.setPage}
                  loading={summary.loading}
                />
              </div>
            </Card>
          ) : null}

          {/* TAB 4: AUDIT CORRECTIONS */}
          {activeTab === 'corrections' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <CardTitle className="font-serif text-lg font-semibold text-navy">Attendance Corrections</CardTitle>
                  <CardDescription className="text-xs sm:text-sm">Attendance corrections are recorded in history.</CardDescription>
                </div>
                <Button
                  size="sm"
                  className="shrink-0 max-sm:min-h-[44px]"
                  onClick={() => setCorrectionDialog({})}
                >
                  + New Correction
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <Select
                    value={correctionFilters.registerType}
                    onChange={(e) => setCorrectionFilters({ registerType: e.target.value })}
                    className="w-full sm:h-9 sm:w-44"
                    aria-label="Filter corrections by register type"
                  >
                    <option value="">All register types</option>
                    <option value="DAILY">DAILY</option>
                    <option value="PERIOD">PERIOD</option>
                  </Select>
                }
                page={corrections.page}
                totalPages={corrections.totalPages}
                total={corrections.total}
                pageSize={corrections.pageSize}
                onPageChange={corrections.setPage}
                loading={corrections.loading}
                showPagination={false}
              />
              <CardContent className="p-0">
                {corrections.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : corrections.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load corrections" message={corrections.errorMsg} onRetry={corrections.reload} /></div>
                ) : corrections.data.length === 0 ? (
                  <div className="p-4"><EmptyState variant="plain" title="No corrections recorded" description="Post-lock attendance status corrections appear here." /></div>
                ) : (
                  <>
                    <div className="hidden lg:block">
                      <Table variant="plain">
                        <TableHeader>
                          <TableRow className="hover:bg-transparent">
                            <TableHead className="pl-5">Sl No</TableHead>
                            <TableHead>Timestamp</TableHead>
                            <TableHead>Type</TableHead>
                            <TableHead>Student / Enrollment</TableHead>
                            <TableHead>Status Change</TableHead>
                            <TableHead className="pr-5">Reason</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {corrections.data.map((c, i) => (
                            <TableRow key={c.id}>
                              <TableCell className="whitespace-nowrap pl-5 tabular-nums text-fk-muted">
                                {(corrections.page - 1) * corrections.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted">
                                {c.createdAt?.slice(0, 19).replace('T', ' ')}
                              </TableCell>
                              <TableCell className="text-xs font-medium text-fk-muted">
                                {c.registerType}
                              </TableCell>
                              <TableCell className="text-fk-ink">
                                {enrollmentLabelMap.get(c.enrollmentId) || `${c.enrollmentId.slice(0, 8)}…`}
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-1.5">
                                  <Badge variant={STATUS_BADGE_VARIANT[c.previousStatus] || 'default'}>{c.previousStatus}</Badge>
                                  <span className="text-xs text-fk-muted">→</span>
                                  <Badge variant={STATUS_BADGE_VARIANT[c.newStatus] || 'default'}>{c.newStatus}</Badge>
                                </div>
                              </TableCell>
                              <TableCell className="pr-5">{c.reason}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>

                    <div className="space-y-2.5 p-4 lg:hidden">
                      {corrections.data.map((c) => (
                        <div
                          key={c.id}
                          className="space-y-2 rounded-xl border border-line bg-cream/40 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-navy">
                                {enrollmentLabelMap.get(c.enrollmentId) || `${c.enrollmentId.slice(0, 8)}…`}
                              </p>
                              <p className="mt-0.5 font-mono text-[11px] text-fk-muted">
                                {c.createdAt?.slice(0, 19).replace('T', ' ')}
                              </p>
                            </div>
                            <Badge variant="default">{c.registerType}</Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={STATUS_BADGE_VARIANT[c.previousStatus] || 'default'}>{c.previousStatus}</Badge>
                            <span className="text-xs text-fk-muted">→</span>
                            <Badge variant={STATUS_BADGE_VARIANT[c.newStatus] || 'default'}>{c.newStatus}</Badge>
                          </div>
                          <p className="text-xs text-fk-ink">{c.reason}</p>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
              <div className="border-t border-line px-4 py-3 sm:px-5">
                <ListPagination
                  page={corrections.page}
                  totalPages={corrections.totalPages}
                  total={corrections.total}
                  pageSize={corrections.pageSize}
                  onPageChange={corrections.setPage}
                  loading={corrections.loading}
                />
              </div>
            </Card>
          ) : null}
        </div>

        {createDailyOpen ? (
          <CreateDailyRegisterDialog
            sessions={sessions.data}
            classes={classes.data}
            defaultSessionId={effectiveDailySessionId || defaultSessionId}
            onClose={() => setCreateDailyOpen(false)}
            onCreated={(reg) => {
              dailyRegisters.reload();
              setActiveDailyRegister(reg);
              showToast({
                variant: 'success',
                title: 'Daily register ready',
                message: `${classLabel(reg.classId)} · ${reg.attendanceDate}`,
              });
            }}
          />
        ) : null}

        {createPeriodOpen ? (
          <CreatePeriodRegisterDialog
            sessions={sessions.data}
            classes={classes.data}
            subjects={subjects.data}
            defaultSessionId={effectivePeriodSessionId || defaultSessionId}
            onClose={() => setCreatePeriodOpen(false)}
            onCreated={(reg) => {
              periodRegisters.reload();
              setActivePeriodRegister(reg);
              showToast({
                variant: 'success',
                title: 'Period register ready',
                message: `${classLabel(reg.classId)} · P${reg.periodNumber} · ${reg.attendanceDate}`,
              });
            }}
          />
        ) : null}

        {correctionDialog ? (
          <AttendanceCorrectionDialog
            preset={correctionDialog}
            dailyRegisters={dailyRegisters.data}
            periodRegisters={periodRegisters.data}
            enrollmentLabelMap={enrollmentLabelMap}
            classLabel={classLabel}
            subjectLabel={subjectLabel}
            onClose={() => setCorrectionDialog(null)}
            onSaved={async (saved) => {
              corrections.reload();
              summary.reload();
              if (saved?.registerType === 'DAILY' && activeDailyRegister?.id === saved.registerId) {
                await openDailyRegister(saved.registerId);
              }
              if (saved?.registerType === 'PERIOD' && activePeriodRegister?.id === saved.registerId) {
                await openPeriodRegister(saved.registerId);
              }
              setRegisterSyncTick((t) => t + 1);
              showToast({
                variant: 'success',
                title: 'Attendance correction logged',
                message: `${saved.previousStatus} → ${saved.newStatus}`,
              });
            }}
          />
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}

export default function AdminAttendancePage() {
  return (
    <Suspense
      fallback={
        <PageContainer size="wide" padding="default">
          <LoadingSkeleton rows={4} />
        </PageContainer>
      }
    >
      <AdminAttendanceContent />
    </Suspense>
  );
}

function CreateDailyRegisterDialog({ sessions, classes, defaultSessionId, onClose, onCreated }) {
  const [academicSessionId, setAcademicSessionId] = useState(defaultSessionId || sessions[0]?.id || '');
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [attendanceDate, setAttendanceDate] = useState(() => todayIsoDate());
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const res = await submit('/api/v1/attendance/daily/registers', {
        academicSessionId,
        classId,
        attendanceDate,
      });
      onCreated(res?.data);
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Create Daily Register"
      titleClassName="text-base"
      description="Initialize a daily roll-call register for a class and date."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not create daily register" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Class scope</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cdr-session" required>Academic Session</Label>
              <Select id="cdr-session" value={academicSessionId} onChange={(e) => setAcademicSessionId(e.target.value)} required>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cdr-class" required>Class</Label>
              <Select id="cdr-class" value={classId} onChange={(e) => setClassId(e.target.value)} required>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                ))}
              </Select>
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Roll-call schedule</h3>
          <div className="space-y-1.5">
            <Label htmlFor="cdr-date" required>Attendance Date</Label>
            <Input id="cdr-date" type="date" value={attendanceDate} onChange={(e) => setAttendanceDate(e.target.value)} required />
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !academicSessionId || !classId}>
            {loading ? 'Creating…' : 'Create & Open'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CreatePeriodRegisterDialog({ sessions, classes, subjects, defaultSessionId, onClose, onCreated }) {
  const [academicSessionId, setAcademicSessionId] = useState(defaultSessionId || sessions[0]?.id || '');
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [subjectId, setSubjectId] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(() => todayIsoDate());
  const [periodNumber, setPeriodNumber] = useState('1');
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  const mappedSubjects = useApiList(
    academicSessionId && classId
      ? `/api/v1/classes/${classId}/subjects?academicSessionId=${academicSessionId}`
      : null
  );

  const subjectOptions =
    mappedSubjects.data.length > 0
      ? mappedSubjects.data.map((m) => ({ id: m.subjectId, label: `${m.subjectCode || ''} — ${m.subjectName || m.subjectId}` }))
      : subjects.map((s) => ({ id: s.id, label: `${s.code} — ${s.name}` }));

  const effectiveSubjectId = subjectId || subjectOptions[0]?.id || '';

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const res = await submit('/api/v1/attendance/period/registers', {
        academicSessionId,
        classId,
        subjectId: effectiveSubjectId,
        attendanceDate,
        periodNumber: Number.parseInt(periodNumber, 10),
      });
      onCreated(res?.data);
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Create Period Register"
      titleClassName="text-base"
      description="Subject must be mapped in Class Curriculum for the selected session."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not create period register" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Class &amp; subject scope</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cpr-session" required>Academic Session</Label>
              <Select
                id="cpr-session"
                value={academicSessionId}
                onChange={(e) => {
                  setAcademicSessionId(e.target.value);
                  setSubjectId('');
                }}
                required
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cpr-class" required>Class</Label>
              <Select
                id="cpr-class"
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setSubjectId('');
                }}
                required
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="cpr-subject" required>
                Subject {mappedSubjects.data.length === 0 ? '(Map in Academics → Curriculum first)' : ''}
              </Label>
              <Select id="cpr-subject" value={effectiveSubjectId} onChange={(e) => setSubjectId(e.target.value)} required>
                {subjectOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </Select>
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Period schedule</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cpr-date" required>Date</Label>
              <Input id="cpr-date" type="date" value={attendanceDate} onChange={(e) => setAttendanceDate(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cpr-period" required>Period (1–24)</Label>
              <Input
                id="cpr-period"
                type="number"
                min={1}
                max={24}
                value={periodNumber}
                onChange={(e) => setPeriodNumber(e.target.value)}
                required
              />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !academicSessionId || !classId || !effectiveSubjectId}>
            {loading ? 'Creating…' : 'Create & Open'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function AttendanceCorrectionDialog({
  preset,
  dailyRegisters,
  periodRegisters,
  enrollmentLabelMap,
  classLabel,
  subjectLabel,
  onClose,
  onSaved,
}) {
  const [registerType, setRegisterType] = useState(preset?.registerType || 'DAILY');
  const [registerId, setRegisterId] = useState(preset?.registerId || '');
  const [recordId, setRecordId] = useState(preset?.recordId || '');
  const [newStatus, setNewStatus] = useState(
    preset?.currentStatus === 'PRESENT' ? 'ABSENT' : 'PRESENT'
  );
  const [reason, setReason] = useState('');
  const [records, setRecords] = useState([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  const registerList = registerType === 'DAILY' ? dailyRegisters : periodRegisters;

  async function handleSelectRegister(nextRegId) {
    setRegisterId(nextRegId);
    setRecordId('');
    setRecords([]);
    if (!nextRegId) return;
    setLoadingRecords(true);
    try {
      const endpoint =
        registerType === 'DAILY'
          ? `/api/v1/attendance/daily/registers/${nextRegId}`
          : `/api/v1/attendance/period/registers/${nextRegId}`;
      const res = await apiFetch(endpoint);
      const list = Array.isArray(res?.data?.records) ? res.data.records : [];
      setRecords(list);
      if (list[0]?.id) setRecordId(list[0].id);
    } catch {
      setRecords([]);
    } finally {
      setLoadingRecords(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const res = await submit('/api/v1/attendance/corrections', {
        registerType,
        registerId,
        recordId,
        newStatus,
        reason: reason.trim(),
      });
      await onSaved(res?.data);
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Record Attendance Correction"
      titleClassName="text-base"
      description="Atomically update an existing attendance record and log a permanent correction."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not apply correction" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Target record</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          {preset?.recordId ? (
            <div className="rounded-lg border border-fk-border bg-fk-canvas px-3 py-2 text-xs">
              <p className="font-medium text-fk-ink">
                {preset.studentName} · Current status: <strong>{preset.currentStatus}</strong>
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cor-type">Register Type</Label>
                  <Select
                    id="cor-type"
                    value={registerType}
                    onChange={(e) => {
                      setRegisterType(e.target.value);
                      setRegisterId('');
                      setRecordId('');
                      setRecords([]);
                    }}
                  >
                    <option value="DAILY">DAILY</option>
                    <option value="PERIOD">PERIOD</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cor-reg" required>Register</Label>
                  <Select
                    id="cor-reg"
                    value={registerId}
                    onChange={(e) => handleSelectRegister(e.target.value)}
                    required
                  >
                    <option value="">Select register…</option>
                    {registerList.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.attendanceDate} · {classLabel(r.classId)}
                        {r.periodNumber ? ` · P${r.periodNumber}` : ''}
                        {r.subjectId ? ` · ${subjectLabel(r.subjectId)}` : ''}
                        {r.isLocked ? ' [LOCKED]' : ''}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cor-rec" required>Marked Student Record</Label>
                <Select
                  id="cor-rec"
                  value={recordId}
                  onChange={(e) => setRecordId(e.target.value)}
                  disabled={loadingRecords || records.length === 0}
                  required
                >
                  <option value="">
                    {loadingRecords
                      ? 'Loading records…'
                      : records.length === 0
                        ? 'Select a register with saved marks…'
                        : 'Select student record…'}
                  </option>
                  {records.map((rec) => (
                    <option key={rec.id} value={rec.id}>
                      {enrollmentLabelMap?.get(rec.enrollmentId) || `Enrollment ${rec.enrollmentId.slice(0, 8)}…`} — Current: {rec.status}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          )}
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Correction details</h3>
          <div className="space-y-1.5">
            <Label htmlFor="cor-status" required>New Status</Label>
            <Select id="cor-status" value={newStatus} onChange={(e) => setNewStatus(e.target.value)} required>
              <option value="PRESENT">PRESENT</option>
              <option value="ABSENT">ABSENT</option>
              <option value="LATE">LATE</option>
              <option value="LEAVE">LEAVE</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cor-reason" required>Mandatory Audit Reason</Label>
            <Input
              id="cor-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              maxLength={500}
              placeholder="e.g., Medical certificate verified by principal"
            />
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !registerId || !recordId || !reason.trim()}>
            {loading ? 'Submitting…' : 'Apply Correction'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
