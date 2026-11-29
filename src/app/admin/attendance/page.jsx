'use client';

import { useMemo, useState } from 'react';
import { DailyRegister } from '@/components/attendance/daily-register';
import { PeriodRegister } from '@/components/attendance/period-register';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls } from '@/components/layout/list-controls';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const TABS = [
  { id: 'daily', label: 'Daily Registers' },
  { id: 'period', label: 'Period Registers' },
  { id: 'summary', label: 'Attendance Summary' },
  { id: 'corrections', label: 'Audit Corrections' },
];

const STATUS_BADGE_VARIANT = {
  PRESENT: 'success',
  ABSENT: 'danger',
  LATE: 'warning',
  LEAVE: 'info',
};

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

export default function AdminAttendancePage() {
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

  const [activeTab, setActiveTab] = useState('daily');
  const { toast, showToast, clearToast } = useToastState();

  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const subjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);

  const defaultSessionId =
    sessions.data.find((s) => s.isActive)?.id || sessions.data[0]?.id || '';

  // Tab 1: Daily Registers state
  const [dailySessionId, setDailySessionId] = useState('');
  const [dailyClassFilter, setDailyClassFilter] = useState('');
  const [dailyFromDate, setDailyFromDate] = useState('');
  const [dailyToDate, setDailyToDate] = useState('');
  const [dailyLockFilter, setDailyLockFilter] = useState('');

  const effectiveDailySessionId = dailySessionId || defaultSessionId;
  const dailyFilters = useMemo(
    () => ({
      academicSessionId: effectiveDailySessionId,
      classId: dailyClassFilter,
      fromDate: dailyFromDate,
      toDate: dailyToDate && (!dailyFromDate || dailyToDate >= dailyFromDate) ? dailyToDate : '',
      isLocked: dailyLockFilter,
    }),
    [effectiveDailySessionId, dailyClassFilter, dailyFromDate, dailyToDate, dailyLockFilter]
  );

  const dailyRegisters = usePaginatedList(
    isAuthorized ? '/api/v1/attendance/daily/registers' : null,
    { pageSize: 25, filters: dailyFilters }
  );

  const [createDailyOpen, setCreateDailyOpen] = useState(false);
  const [activeDailyRegister, setActiveDailyRegister] = useState(null);
  const [dailyDetailLoading, setDailyDetailLoading] = useState(false);
  const [dailySaving, setDailySaving] = useState(false);
  const [dailyLockBusyId, setDailyLockBusyId] = useState('');

  // Tab 2: Period Registers state
  const [periodSessionId, setPeriodSessionId] = useState('');
  const [periodClassFilter, setPeriodClassFilter] = useState('');
  const [periodSubjectFilter, setPeriodSubjectFilter] = useState('');
  const [periodFromDate, setPeriodFromDate] = useState('');
  const [periodToDate, setPeriodToDate] = useState('');
  const [periodLockFilter, setPeriodLockFilter] = useState('');

  const effectivePeriodSessionId = periodSessionId || defaultSessionId;
  const periodFilters = useMemo(
    () => ({
      academicSessionId: effectivePeriodSessionId,
      classId: periodClassFilter,
      subjectId: periodSubjectFilter,
      fromDate: periodFromDate,
      toDate: periodToDate && (!periodFromDate || periodToDate >= periodFromDate) ? periodToDate : '',
      isLocked: periodLockFilter,
    }),
    [effectivePeriodSessionId, periodClassFilter, periodSubjectFilter, periodFromDate, periodToDate, periodLockFilter]
  );

  const periodRegisters = usePaginatedList(
    isAuthorized ? '/api/v1/attendance/period/registers' : null,
    { pageSize: 25, filters: periodFilters }
  );

  const [createPeriodOpen, setCreatePeriodOpen] = useState(false);
  const [activePeriodRegister, setActivePeriodRegister] = useState(null);
  const [periodDetailLoading, setPeriodDetailLoading] = useState(false);
  const [periodSaving, setPeriodSaving] = useState(false);
  const [periodLockBusyId, setPeriodLockBusyId] = useState('');

  // Roster for currently open Daily or Period register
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
    const stuMap = new Map(summaryStudents.data.map((s) => [s.id, s]));
    const map = new Map();
    for (const enr of summaryEnrollments.data) {
      const st = stuMap.get(enr.studentId);
      map.set(
        enr.id,
        st
          ? `${st.fullName}${enr.rollNumber ? ` (Roll ${enr.rollNumber})` : ` (${st.admissionNumber})`}`
          : enr.id.slice(0, 8)
      );
    }
    return map;
  }, [summaryEnrollments.data, summaryStudents.data]);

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
    return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : id || '—';
  };
  const subjectLabel = (id) => {
    const s = subjects.data.find((x) => x.id === id);
    return s ? `${s.code} — ${s.name}` : id || '—';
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
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </main>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const avgPct = summary.data.length
    ? Math.round((summary.data.reduce((s, r) => s + r.attendancePercentage, 0) / summary.data.length) * 100) / 100
    : 0;

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Attendance"
      activePath="/admin/attendance"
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
          <SectionHeader className="hidden sm:flex"
            title="Attendance"
            description="Create, mark, lock/unlock, summarize, and audit dual daily & period attendance registers."
          />

          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
            <StatCard title="Daily Registers" value={dailyRegisters.loading ? '—' : dailyRegisters.total} subtitle="Institutional days" />
            <StatCard title="Period Registers" value={periodRegisters.loading ? '—' : periodRegisters.total} subtitle="Subject sessions" />
            <StatCard
              title="Avg Attendance"
              value={summary.loading || !effectiveSummarySessionId ? '—' : `${avgPct}%`}
              subtitle={`${summaryRegisterType} (loaded page)`}
            />
            <StatCard title="Audit Corrections" value={corrections.loading ? '—' : corrections.total} subtitle="Logged overrides" />
          </div>

          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 dark:border-slate-800" role="tablist" aria-label="Attendance workspace tabs">
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={
                    active
                      ? 'rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white'
                      : 'rounded-lg px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: DAILY REGISTERS */}
          {activeTab === 'daily' ? (
            <div className="space-y-3.5 sm:space-y-6">
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Daily Institutional Registers</CardTitle>
                    <CardDescription>Official attendance registers used for student attendance percentage (`OD-08`).</CardDescription>
                  </div>
                  <Button
                    size="sm"
                    disabled={!effectiveDailySessionId || classes.data.length === 0}
                    onClick={() => setCreateDailyOpen(true)}
                  >
                    + Create Daily Register
                  </Button>
                </CardHeader>
                <ListControls
                  filters={
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={effectiveDailySessionId}
                        onChange={(e) => setDailySessionId(e.target.value)}
                        className="h-9 w-40"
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
                        className="h-9 w-44"
                        aria-label="Filter daily registers by class"
                      >
                        <option value="">All classes</option>
                        {classes.data.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                        ))}
                      </Select>
                      <Input
                        type="date"
                        value={dailyFromDate}
                        onChange={(e) => setDailyFromDate(e.target.value)}
                        aria-label="From date"
                        className="h-9 w-36"
                      />
                      <Input
                        type="date"
                        value={dailyToDate}
                        onChange={(e) => setDailyToDate(e.target.value)}
                        aria-label="To date"
                        className="h-9 w-36"
                      />
                      <Select
                        value={dailyLockFilter}
                        onChange={(e) => setDailyLockFilter(e.target.value)}
                        className="h-9 w-32"
                        aria-label="Filter by lock status"
                      >
                        <option value="">All locks</option>
                        <option value="false">Open</option>
                        <option value="true">Locked</option>
                      </Select>
                    </div>
                  }
                  page={dailyRegisters.page}
                  totalPages={dailyRegisters.totalPages}
                  total={dailyRegisters.total}
                  pageSize={dailyRegisters.pageSize}
                  onPageChange={dailyRegisters.setPage}
                  loading={dailyRegisters.loading}
                />
                <CardContent className="p-0">
                  {dailyRegisters.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={4} /></div>
                  ) : dailyRegisters.errorMsg ? (
                    <div className="p-4"><ErrorBanner title="Could not load daily registers" message={dailyRegisters.errorMsg} onRetry={dailyRegisters.reload} /></div>
                  ) : dailyRegisters.data.length === 0 ? (
                    <div className="p-4"><EmptyState title="No daily registers" description="Create a daily register to begin marking roll call." /></div>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-full border-collapse text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-3">Date</th>
                            <th className="px-4 py-3">Class</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {dailyRegisters.data.map((r) => (
                            <tr key={r.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                              <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">{r.attendanceDate}</td>
                              <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{classLabel(r.classId)}</td>
                              <td className="px-4 py-3">
                                <Badge variant={r.isLocked ? 'warning' : 'success'}>{r.isLocked ? 'LOCKED' : 'OPEN'}</Badge>
                              </td>
                              <td className="px-4 py-3 text-right">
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
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>

              {dailyDetailLoading ? (
                <LoadingSkeleton rows={5} />
              ) : activeDailyRegister ? (
                <Card>
                  <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        Roll Call — {classLabel(activeDailyRegister.classId)} ({activeDailyRegister.attendanceDate})
                        <Badge variant={activeDailyRegister.isLocked ? 'warning' : 'success'}>
                          {activeDailyRegister.isLocked ? 'LOCKED' : 'OPEN'}
                        </Badge>
                      </CardTitle>
                      <CardDescription>
                        Mark P/A/L/Lv below and click Save Changes. Locked registers require unlocking or Audit Corrections.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={dailyLockBusyId === activeDailyRegister.id}
                        onClick={() => handleToggleDailyLock(activeDailyRegister)}
                      >
                        {activeDailyRegister.isLocked ? 'Unlock Register' : 'Lock Register'}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setActiveDailyRegister(null)}>
                        Close
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
                    {activeDailyRegister.isLocked ? (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                        Register is locked. Direct roll call edits are disabled — use <strong>Audit Corrections</strong> or click <strong>Unlock Register</strong>.
                      </div>
                    ) : null}

                    {rosterEnrollments.loading || rosterStudentsLookup.loading ? (
                      <LoadingSkeleton rows={4} />
                    ) : (
                      <DailyRegister
                        key={`${activeDailyRegister.id}-${registerSyncTick}-${activeDailyRegister.isLocked ? 'L' : 'O'}`}
                        students={rosterStudents}
                        initialRecords={activeDailyRegister.records || []}
                        disabled={activeDailyRegister.isLocked}
                        saving={dailySaving}
                        onSave={handleSaveDailyRecords}
                      />
                    )}

                    {activeDailyRegister.isLocked && (activeDailyRegister.records || []).length > 0 ? (
                      <div className="space-y-2 pt-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Post-Lock Audit Corrections
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {(activeDailyRegister.records || []).map((rec) => {
                            const st = rosterStudents.find((s) => s.id === rec.enrollmentId);
                            return (
                              <Button
                                key={rec.id}
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setCorrectionDialog({
                                    registerType: 'DAILY',
                                    registerId: activeDailyRegister.id,
                                    recordId: rec.id,
                                    studentName: st?.name || rec.enrollmentId.slice(0, 8),
                                    currentStatus: rec.status,
                                  })
                                }
                              >
                                Correct {st?.name || rec.enrollmentId.slice(0, 8)} ({rec.status})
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
            <div className="space-y-3.5 sm:space-y-6">
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Period Attendance Registers</CardTitle>
                    <CardDescription>Subject/period-level engagement tracking.</CardDescription>
                  </div>
                  <Button
                    size="sm"
                    disabled={!effectivePeriodSessionId || classes.data.length === 0 || subjects.data.length === 0}
                    onClick={() => setCreatePeriodOpen(true)}
                  >
                    + Create Period Register
                  </Button>
                </CardHeader>
                <ListControls
                  filters={
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={effectivePeriodSessionId}
                        onChange={(e) => setPeriodSessionId(e.target.value)}
                        className="h-9 w-40"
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
                        className="h-9 w-40"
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
                        className="h-9 w-44"
                        aria-label="Filter period registers by subject"
                      >
                        <option value="">All subjects</option>
                        {subjects.data.map((sub) => (
                          <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>
                        ))}
                      </Select>
                      <Input
                        type="date"
                        value={periodFromDate}
                        onChange={(e) => setPeriodFromDate(e.target.value)}
                        aria-label="From date"
                        className="h-9 w-36"
                      />
                      <Input
                        type="date"
                        value={periodToDate}
                        onChange={(e) => setPeriodToDate(e.target.value)}
                        aria-label="To date"
                        className="h-9 w-36"
                      />
                      <Select
                        value={periodLockFilter}
                        onChange={(e) => setPeriodLockFilter(e.target.value)}
                        className="h-9 w-32"
                        aria-label="Filter by lock status"
                      >
                        <option value="">All locks</option>
                        <option value="false">Open</option>
                        <option value="true">Locked</option>
                      </Select>
                    </div>
                  }
                  page={periodRegisters.page}
                  totalPages={periodRegisters.totalPages}
                  total={periodRegisters.total}
                  pageSize={periodRegisters.pageSize}
                  onPageChange={periodRegisters.setPage}
                  loading={periodRegisters.loading}
                />
                <CardContent className="p-0">
                  {periodRegisters.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={4} /></div>
                  ) : periodRegisters.errorMsg ? (
                    <div className="p-4"><ErrorBanner title="Could not load period registers" message={periodRegisters.errorMsg} onRetry={periodRegisters.reload} /></div>
                  ) : periodRegisters.data.length === 0 ? (
                    <div className="p-4"><EmptyState title="No period registers" description="Create a period register for a mapped class subject." /></div>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-full border-collapse text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-3">Date</th>
                            <th className="px-4 py-3">Period</th>
                            <th className="px-4 py-3">Class</th>
                            <th className="px-4 py-3">Subject</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {periodRegisters.data.map((r) => (
                            <tr key={r.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                              <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">{r.attendanceDate}</td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">P{r.periodNumber}</td>
                              <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{classLabel(r.classId)}</td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{subjectLabel(r.subjectId)}</td>
                              <td className="px-4 py-3">
                                <Badge variant={r.isLocked ? 'warning' : 'success'}>{r.isLocked ? 'LOCKED' : 'OPEN'}</Badge>
                              </td>
                              <td className="px-4 py-3 text-right">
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
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>

              {periodDetailLoading ? (
                <LoadingSkeleton rows={5} />
              ) : activePeriodRegister ? (
                <Card>
                  <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        {classLabel(activePeriodRegister.classId)} — Period {activePeriodRegister.periodNumber}
                        <Badge variant={activePeriodRegister.isLocked ? 'warning' : 'success'}>
                          {activePeriodRegister.isLocked ? 'LOCKED' : 'OPEN'}
                        </Badge>
                      </CardTitle>
                      <CardDescription>{subjectLabel(activePeriodRegister.subjectId)} · {activePeriodRegister.attendanceDate}</CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={periodLockBusyId === activePeriodRegister.id}
                        onClick={() => handleTogglePeriodLock(activePeriodRegister)}
                      >
                        {activePeriodRegister.isLocked ? 'Unlock Register' : 'Lock Register'}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setActivePeriodRegister(null)}>
                        Close
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
                    {activePeriodRegister.isLocked ? (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                        Period register is locked. Use Audit Corrections or Unlock Register to modify marks.
                      </div>
                    ) : null}

                    {rosterEnrollments.loading || rosterStudentsLookup.loading ? (
                      <LoadingSkeleton rows={4} />
                    ) : (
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
                    )}
                  </CardContent>
                </Card>
              ) : null}
            </div>
          ) : null}

          {/* TAB 3: ATTENDANCE SUMMARY */}
          {activeTab === 'summary' ? (
            <Card>
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Attendance Summary</CardTitle>
                <CardDescription>
                  Session-scoped attendance breakdown (`(Present + Late) / Total` per `OD-08`).
                </CardDescription>
              </CardHeader>
              <ListControls
                filters={
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={effectiveSummarySessionId}
                      onChange={(e) => setSummarySessionId(e.target.value)}
                      className="h-9 w-40"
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
                      className="h-9 w-32"
                      aria-label="Register type"
                    >
                      <option value="DAILY">DAILY</option>
                      <option value="PERIOD">PERIOD</option>
                    </Select>
                    <Select
                      value={summaryClassId}
                      onChange={(e) => setSummaryClassId(e.target.value)}
                      className="h-9 w-44"
                      aria-label="Filter by class"
                    >
                      <option value="">All classes</option>
                      {classes.data.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                      ))}
                    </Select>
                    {summaryRegisterType === 'PERIOD' ? (
                      <Select
                        value={summarySubjectId}
                        onChange={(e) => setSummarySubjectId(e.target.value)}
                        className="h-9 w-44"
                        aria-label="Filter by subject"
                      >
                        <option value="">All subjects</option>
                        {subjects.data.map((sub) => (
                          <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>
                        ))}
                      </Select>
                    ) : null}
                    <Input
                      type="date"
                      value={summaryFromDate}
                      onChange={(e) => setSummaryFromDate(e.target.value)}
                      aria-label="Summary from date"
                      className="h-9 w-36"
                    />
                    <Input
                      type="date"
                      value={summaryToDate}
                      onChange={(e) => setSummaryToDate(e.target.value)}
                      aria-label="Summary to date"
                      className="h-9 w-36"
                    />
                  </div>
                }
                page={summary.page}
                totalPages={summary.totalPages}
                total={summary.total}
                pageSize={summary.pageSize}
                onPageChange={summary.setPage}
                loading={summary.loading}
              />
              <CardContent className="p-0">
                {summaryDateError ? (
                  <div className="p-4"><ErrorBanner title="Invalid date range" message={summaryDateError} /></div>
                ) : !effectiveSummarySessionId ? (
                  <div className="p-4"><EmptyState title="No academic session" description="Create or activate an academic session to view attendance summaries." /></div>
                ) : summary.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : summary.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load summary" message={summary.errorMsg} onRetry={summary.reload} /></div>
                ) : summary.data.length === 0 ? (
                  <div className="p-4"><EmptyState title="No attendance data" description="Attendance summaries appear once registers are marked." /></div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Student</th>
                          <th className="px-4 py-3">Present</th>
                          <th className="px-4 py-3">Absent</th>
                          <th className="px-4 py-3">Late</th>
                          <th className="px-4 py-3">Leave</th>
                          <th className="px-4 py-3">Total</th>
                          <th className="px-4 py-3">Percentage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {summary.data.map((r) => (
                          <tr key={r.enrollmentId} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                              {enrollmentLabelMap.get(r.enrollmentId) || `${r.enrollmentId.slice(0, 8)}…`}
                            </td>
                            <td className="px-4 py-3 text-emerald-600 dark:text-emerald-400">{r.presentCount}</td>
                            <td className="px-4 py-3 text-rose-600 dark:text-rose-400">{r.absentCount}</td>
                            <td className="px-4 py-3 text-amber-600 dark:text-amber-400">{r.lateCount}</td>
                            <td className="px-4 py-3 text-purple-600 dark:text-purple-400">{r.leaveCount ?? 0}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{r.totalRecords ?? 0}</td>
                            <td className="px-4 py-3">
                              <Badge variant={r.attendancePercentage >= 75 ? 'success' : r.attendancePercentage >= 50 ? 'warning' : 'danger'}>
                                {r.attendancePercentage}%
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* TAB 4: AUDIT CORRECTIONS */}
          {activeTab === 'corrections' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Attendance Corrections</CardTitle>
                  <CardDescription>Immutable audited adjustments (`CORRECTION` outbox event + `attendance_corrections`).</CardDescription>
                </div>
                <Button size="sm" onClick={() => setCorrectionDialog({})}>
                  + New Correction
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <Select
                    value={correctionFilters.registerType}
                    onChange={(e) => setCorrectionFilters({ registerType: e.target.value })}
                    className="h-9 w-44"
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
              />
              <CardContent className="p-0">
                {corrections.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : corrections.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load corrections" message={corrections.errorMsg} onRetry={corrections.reload} /></div>
                ) : corrections.data.length === 0 ? (
                  <div className="p-4"><EmptyState title="No corrections recorded" description="Post-lock attendance status corrections appear here." /></div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Timestamp</th>
                          <th className="px-4 py-3">Type</th>
                          <th className="px-4 py-3">Student / Enrollment</th>
                          <th className="px-4 py-3">Status Change</th>
                          <th className="px-4 py-3">Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {corrections.data.map((c) => (
                          <tr key={c.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                              {c.createdAt?.slice(0, 19).replace('T', ' ')}
                            </td>
                            <td className="px-4 py-3"><Badge variant="default">{c.registerType}</Badge></td>
                            <td className="px-4 py-3 text-slate-800 dark:text-slate-200">
                              {enrollmentLabelMap.get(c.enrollmentId) || `${c.enrollmentId.slice(0, 8)}…`}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5">
                                <Badge variant={STATUS_BADGE_VARIANT[c.previousStatus] || 'default'}>{c.previousStatus}</Badge>
                                <span className="text-xs text-slate-400">→</span>
                                <Badge variant={STATUS_BADGE_VARIANT[c.newStatus] || 'default'}>{c.newStatus}</Badge>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{c.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>

        {createDailyOpen ? (
          <CreateDailyRegisterDialog
            sessions={sessions.data}
            classes={classes.data}
            defaultSessionId={effectiveDailySessionId}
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
            defaultSessionId={effectivePeriodSessionId}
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
    <Dialog open onClose={onClose} title="Create Daily Register" description="Initialize a daily roll-call register for a class and date.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="space-y-1.5">
          <Label htmlFor="cdr-session">Academic Session</Label>
          <Select id="cdr-session" value={academicSessionId} onChange={(e) => setAcademicSessionId(e.target.value)} required>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
            ))}
          </Select>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cdr-class">Class</Label>
            <Select id="cdr-class" value={classId} onChange={(e) => setClassId(e.target.value)} required>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cdr-date">Attendance Date</Label>
            <Input id="cdr-date" type="date" value={attendanceDate} onChange={(e) => setAttendanceDate(e.target.value)} required />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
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
    <Dialog open onClose={onClose} title="Create Period Register" description="Subject must be mapped in Class Curriculum for the selected session.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cpr-session">Academic Session</Label>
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
            <Label htmlFor="cpr-class">Class</Label>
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
            <Label htmlFor="cpr-subject">Subject {mappedSubjects.data.length === 0 ? '(Map in Academics → Curriculum first)' : ''}</Label>
            <Select id="cpr-subject" value={effectiveSubjectId} onChange={(e) => setSubjectId(e.target.value)} required>
              {subjectOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>{opt.label}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cpr-date">Date</Label>
            <Input id="cpr-date" type="date" value={attendanceDate} onChange={(e) => setAttendanceDate(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cpr-period">Period (1–24)</Label>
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
        <div className="flex justify-end gap-2 pt-2">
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
      description="Atomically update an existing attendance record and log a permanent audit correction."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}

        {preset?.recordId ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
            <p className="font-medium text-slate-900 dark:text-slate-100">
              {preset.studentName} · Current status: <strong>{preset.currentStatus}</strong>
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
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
                <Label htmlFor="cor-reg">Register</Label>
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
              <Label htmlFor="cor-rec">Marked Student Record</Label>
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
                    Enrollment {rec.enrollmentId.slice(0, 8)}… — Current: {rec.status}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="cor-status">New Status</Label>
          <Select id="cor-status" value={newStatus} onChange={(e) => setNewStatus(e.target.value)} required>
            <option value="PRESENT">PRESENT</option>
            <option value="ABSENT">ABSENT</option>
            <option value="LATE">LATE</option>
            <option value="LEAVE">LEAVE</option>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="cor-reason">Mandatory Audit Reason</Label>
          <Input
            id="cor-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            maxLength={500}
            placeholder="e.g., Medical certificate verified by principal"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !registerId || !recordId || !reason.trim()}>
            {loading ? 'Submitting…' : 'Apply Correction'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
