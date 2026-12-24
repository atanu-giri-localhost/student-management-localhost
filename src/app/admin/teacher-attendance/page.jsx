'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChevronLeftIcon, ChevronRightIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useSession } from '@/lib/auth/use-session';
import { formatDisplayDate, isValidCalendarDate, todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';
import { cn } from '@/lib/utils';

const STATUS_OPTIONS = [
  {
    value: 'PRESENT',
    shortLabel: 'P',
    label: 'Present',
    active: 'border-fk-green bg-fk-green text-white',
    idleHover: 'hover:border-fk-green hover:bg-fk-green/10 hover:text-fk-green',
  },
  {
    value: 'ABSENT',
    shortLabel: 'A',
    label: 'Absent',
    active: 'border-fk-danger bg-fk-danger text-white',
    idleHover: 'hover:border-fk-danger hover:bg-fk-danger/10 hover:text-fk-danger',
  },
  {
    value: 'LATE',
    shortLabel: 'L',
    label: 'Late',
    active: 'border-fk-orange bg-fk-orange text-fk-ink',
    idleHover: 'hover:border-fk-orange hover:bg-fk-orange/10 hover:text-fk-orange',
  },
  {
    value: 'LEAVE',
    shortLabel: 'Lv',
    label: 'Leave',
    active: 'border-fk-blue bg-fk-blue text-white',
    idleHover: 'hover:border-fk-blue hover:bg-fk-blue/10 hover:text-fk-blue',
  },
];

const IDLE_BUTTON = 'border-fk-border bg-fk-surface text-fk-muted';

function toInitials(name) {
  if (!name || typeof name !== 'string') return '?';
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function shiftIsoDate(dateStr, deltaDays) {
  if (!isValidCalendarDate(dateStr)) return todayIsoDate();
  const [year, month, day] = dateStr.split('-').map((part) => Number.parseInt(part, 10));
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = String(shifted.getUTCFullYear()).padStart(4, '0');
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function AdminTeacherAttendancePage() {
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
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  const [teachers, setTeachers] = useState([]);
  const [teachersLoading, setTeachersLoading] = useState(true);
  const [teachersError, setTeachersError] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(() => todayIsoDate());
  const [statuses, setStatuses] = useState({});
  const [remarks, setRemarks] = useState({});
  const [loadedStatuses, setLoadedStatuses] = useState({});
  const [loadedRemarks, setLoadedRemarks] = useState({});
  const [hasChanges, setHasChanges] = useState(false);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedAt, setSavedAt] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const { toast, showToast, clearToast } = useToastState();
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!isAuthorized) return undefined;
    let cancelled = false;
    async function load() {
      setTeachersLoading(true);
      setTeachersError('');
      try {
        const res = await apiFetch('/api/v1/teachers?employmentStatus=ACTIVE&pageSize=100');
        if (cancelled) return;
        setTeachers(Array.isArray(res?.data) ? res.data : []);
      } catch (err) {
        if (!cancelled) setTeachersError(err?.message || 'Unable to load teachers.');
      } finally {
        if (!cancelled) setTeachersLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [isAuthorized]);

  const loadRecords = useCallback(
    async (signal) => {
      if (!isAuthorized || !isValidCalendarDate(attendanceDate)) return;
      const seq = ++requestSeqRef.current;
      setRecordsLoading(true);
      setErrorMsg('');
      try {
        const res = await apiFetch(
          `/api/v1/attendance/teachers?fromDate=${encodeURIComponent(attendanceDate)}&toDate=${encodeURIComponent(attendanceDate)}&pageSize=100`
        );
        if (signal?.cancelled || seq !== requestSeqRef.current) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        const nextStatuses = {};
        const nextRemarks = {};
        for (const row of rows) {
          nextStatuses[row.teacherProfileId] = row.status;
          if (row.remarks) nextRemarks[row.teacherProfileId] = row.remarks;
        }
        setStatuses(nextStatuses);
        setRemarks(nextRemarks);
        setLoadedStatuses(nextStatuses);
        setLoadedRemarks(nextRemarks);
        setHasChanges(false);
        setSavedAt(rows.length > 0 ? attendanceDate : '');
      } catch (err) {
        if (signal?.cancelled || seq !== requestSeqRef.current) return;
        setErrorMsg(err?.message || 'Unable to load teacher attendance.');
      } finally {
        if (!signal?.cancelled && seq === requestSeqRef.current) {
          setRecordsLoading(false);
        }
      }
    },
    [isAuthorized, attendanceDate]
  );

  useEffect(() => {
    if (!isAuthorized) return undefined;
    const signal = { cancelled: false };
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadRecords(signal);
    return () => {
      signal.cancelled = true;
    };
  }, [isAuthorized, loadRecords]);

  const counts = useMemo(() => {
    const summary = { PRESENT: 0, ABSENT: 0, LATE: 0, LEAVE: 0, unmarked: 0 };
    for (const teacher of teachers) {
      const status = statuses[teacher.id];
      if (status && Object.prototype.hasOwnProperty.call(summary, status)) {
        summary[status] += 1;
      } else {
        summary.unmarked += 1;
      }
    }
    return summary;
  }, [teachers, statuses]);

  const filteredTeachers = useMemo(() => {
    const query = searchInput.trim().toLowerCase();
    return teachers.filter((teacher) => {
      if (query) {
        const name = (teacher.fullName || '').toLowerCase();
        const code = (teacher.employeeCode || '').toLowerCase();
        if (!name.includes(query) && !code.includes(query)) return false;
      }
      const currentStatus = statuses[teacher.id] || '';
      if (statusFilter === 'UNMARKED') return !currentStatus;
      if (statusFilter && currentStatus !== statusFilter) return false;
      return true;
    });
  }, [teachers, searchInput, statusFilter, statuses]);

  const activeFilterCount = (searchInput.trim() ? 1 : 0) + (statusFilter ? 1 : 0);

  function clearFilters() {
    setSearchInput('');
    setStatusFilter('');
  }

  function changeDate(nextDate) {
    if (!isValidCalendarDate(nextDate) || nextDate === attendanceDate) return;
    setAttendanceDate(nextDate);
    setStatuses({});
    setRemarks({});
    setLoadedStatuses({});
    setLoadedRemarks({});
    setHasChanges(false);
    setSavedAt('');
    clearToast();
  }

  function setStatus(teacherId, status) {
    if (saving || recordsLoading) return;
    setStatuses((prev) => ({ ...prev, [teacherId]: status }));
    setHasChanges(true);
  }

  function setRemark(teacherId, value) {
    if (saving || recordsLoading) return;
    setRemarks((prev) => ({ ...prev, [teacherId]: value }));
    setHasChanges(true);
  }

  function markAll(status) {
    if (saving || recordsLoading || teachers.length === 0) return;
    const next = {};
    for (const teacher of teachers) {
      next[teacher.id] = status;
    }
    setStatuses(next);
    setHasChanges(true);
  }

  function resetUnsaved() {
    if (saving || recordsLoading || !hasChanges) return;
    setStatuses({ ...loadedStatuses });
    setRemarks({ ...loadedRemarks });
    setHasChanges(false);
  }

  async function handleSave() {
    if (saving || recordsLoading || !hasChanges) return;
    if (!isValidCalendarDate(attendanceDate)) {
      showToast({
        variant: 'warning',
        title: 'Invalid date',
        message: 'Select a valid attendance date before saving.',
      });
      return;
    }

    const records = [];
    for (const teacher of teachers) {
      const status = statuses[teacher.id];
      if (!status) continue;
      const rawRemark = remarks[teacher.id];
      const trimmed = typeof rawRemark === 'string' ? rawRemark.trim() : '';
      records.push({
        teacherProfileId: teacher.id,
        status,
        remarks: trimmed || null,
      });
    }
    if (records.length === 0) {
      showToast({
        variant: 'warning',
        title: 'No attendance marked',
        message: 'Mark at least one teacher before saving.',
      });
      return;
    }

    const savingDate = attendanceDate;
    const seqAtSave = requestSeqRef.current;
    setSaving(true);
    setErrorMsg('');
    try {
      await apiFetch('/api/v1/attendance/teachers', {
        method: 'POST',
        body: { attendanceDate: savingDate, records },
      });
      if (seqAtSave !== requestSeqRef.current) return;
      setHasChanges(false);
      setSavedAt(savingDate);
      showToast({
        variant: 'success',
        title: 'Attendance saved',
        message: `Saved ${records.length} teacher record${records.length === 1 ? '' : 's'} for ${formatDisplayDate(savingDate)}.`,
      });
      await loadRecords();
    } catch (err) {
      if (seqAtSave !== requestSeqRef.current) return;
      showToast({
        variant: 'error',
        title: 'Unable to save attendance',
        message: err?.message || 'Unable to save teacher attendance.',
      });
    } finally {
      setSaving(false);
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
        <ErrorBanner
          title="Session check failed"
          message={sessionError || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </PageContainer>
    );
  }

  const isToday = attendanceDate === todayIsoDate();
  const statusSummaryText = recordsLoading
    ? `Loading records for ${formatDisplayDate(attendanceDate)}…`
    : hasChanges
      ? 'Unsaved changes'
      : savedAt
        ? `Saved for ${formatDisplayDate(savedAt)}`
        : `No records saved for ${formatDisplayDate(attendanceDate)}`;

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Teacher Attendance"
      activePath="/admin/teacher-attendance"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      {!isAuthorized ? (
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
          targetPortalKey="admin"
          targetPortalLabel="Admin"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Teacher attendance administration is restricted to institute administrators."
        />
      ) : (
        <div className="space-y-5 lg:space-y-6">
          <PageHeader
            title="Teacher Attendance"
            backLink={{ href: '/admin/attendance', label: 'Back to Attendance' }}
            description="Select a date, mark each active teacher, and save changes."
          />

          {toast ? (
            <ToastBanner
              variant={toast.variant}
              title={toast.title}
              message={toast.message}
              onDismiss={clearToast}
            />
          ) : null}

          {teachersError ? <ErrorBanner title="Unable to load teachers" message={teachersError} /> : null}
          {errorMsg ? <ErrorBanner title="Attendance error" message={errorMsg} /> : null}

          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-2">
                <div>
                  <CardTitle className="font-serif text-lg font-semibold text-navy">
                    Mark Teacher Attendance
                  </CardTitle>
                  <CardDescription className="text-xs sm:text-sm">
                    Select a date, mark each teacher, then save to update records.
                  </CardDescription>
                </div>
                <div
                  aria-label="Teacher attendance counts"
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-fk-muted tabular-nums"
                >
                  <span>
                    Total{' '}
                    <strong className="font-semibold text-navy">
                      {teachersLoading ? '—' : teachers.length}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Present{' '}
                    <strong className="font-semibold text-fk-green">
                      {teachersLoading ? '—' : counts.PRESENT}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Absent{' '}
                    <strong className="font-semibold text-fk-danger">
                      {teachersLoading ? '—' : counts.ABSENT}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Late{' '}
                    <strong className="font-semibold text-gold-text">
                      {teachersLoading ? '—' : counts.LATE}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Leave{' '}
                    <strong className="font-semibold text-navy">
                      {teachersLoading ? '—' : counts.LEAVE}
                    </strong>
                  </span>
                </div>
                <p
                  className={cn(
                    'hidden text-xs font-medium lg:block',
                    hasChanges
                      ? 'text-gold-text'
                      : savedAt && !recordsLoading
                        ? 'text-fk-green'
                        : 'text-fk-muted'
                  )}
                >
                  {statusSummaryText}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <div className="flex w-full items-center gap-1.5 sm:w-auto">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => changeDate(shiftIsoDate(attendanceDate, -1))}
                    disabled={saving}
                    aria-label="Previous day"
                    title="Previous day"
                    className="w-9 shrink-0 px-0 max-sm:min-h-[44px] max-sm:min-w-[44px] sm:h-9"
                  >
                    <ChevronLeftIcon className="h-4 w-4" />
                  </Button>
                  <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
                    <Input
                      id="ta-date"
                      type="date"
                      value={attendanceDate}
                      onChange={(e) => changeDate(e.target.value)}
                      placeholder="Select date"
                      aria-label="Attendance date"
                      disabled={saving}
                      className="w-full sm:h-9 sm:w-40"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => changeDate(shiftIsoDate(attendanceDate, 1))}
                    disabled={saving}
                    aria-label="Next day"
                    title="Next day"
                    className="w-9 shrink-0 px-0 max-sm:min-h-[44px] max-sm:min-w-[44px] sm:h-9"
                  >
                    <ChevronRightIcon className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => changeDate(todayIsoDate())}
                    disabled={saving || isToday}
                    className="shrink-0 max-sm:min-h-[44px] sm:h-9"
                  >
                    Today
                  </Button>
                </div>
                <span className="hidden shrink-0 lg:inline-flex">
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSave}
                    disabled={saving || recordsLoading || !hasChanges}
                    className="h-9 px-4"
                  >
                    {saving ? 'Saving…' : 'Save'}
                  </Button>
                </span>
              </div>
            </CardHeader>

            <ListControls
              filters={
                <>
                  <Select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="w-full sm:h-9 sm:w-36"
                    aria-label="Filter by attendance status"
                  >
                    <option value="">All statuses</option>
                    <option value="UNMARKED">Unmarked</option>
                    <option value="PRESENT">Present</option>
                    <option value="ABSENT">Absent</option>
                    <option value="LATE">Late</option>
                    <option value="LEAVE">Leave</option>
                  </Select>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => markAll('PRESENT')}
                      disabled={saving || recordsLoading || teachersLoading || teachers.length === 0}
                      title="Mark all active teachers present"
                      className="max-sm:min-h-[44px] sm:h-9"
                    >
                      All Present
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => markAll('ABSENT')}
                      disabled={saving || recordsLoading || teachersLoading || teachers.length === 0}
                      title="Mark all active teachers absent"
                      className="max-sm:min-h-[44px] sm:h-9"
                    >
                      All Absent
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={resetUnsaved}
                      disabled={saving || recordsLoading || !hasChanges}
                      className="text-fk-muted hover:text-fk-ink max-sm:min-h-[44px] sm:h-9"
                    >
                      Reset Unsaved
                    </Button>
                  </div>
                </>
              }
              searchInput={searchInput}
              onSearchChange={setSearchInput}
              searchPlaceholder="Search by name or code…"
              activeFilterCount={activeFilterCount}
              onClearFilters={clearFilters}
              loading={teachersLoading || recordsLoading}
              showPagination={false}
            />

            <CardContent className="p-0">
              {teachersLoading ? (
                <div className="p-4">
                  <LoadingSkeleton rows={4} />
                </div>
              ) : teachers.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    variant="plain"
                    title="No active teachers"
                    description="Add active teacher profiles in the Teachers module before marking attendance."
                  />
                </div>
              ) : filteredTeachers.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    variant="plain"
                    title="No matching teachers"
                    description="Try adjusting your search or status filter."
                  />
                </div>
              ) : (
                <>
                  <div className="hidden lg:block">
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-14 pl-5">Sl No</TableHead>
                          <TableHead>Teacher</TableHead>
                          <TableHead>Code</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="pr-5">Remarks</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredTeachers.map((teacher, index) => {
                          const status = statuses[teacher.id];
                          const teacherName = teacher.fullName || 'Unnamed teacher';
                          return (
                            <TableRow key={teacher.id}>
                              <TableCell className="pl-5 text-fk-muted">{index + 1}</TableCell>
                              <TableCell className="font-medium text-fk-ink">
                                <div className="flex items-center gap-2.5">
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fk-canvas text-xs font-semibold text-fk-muted">
                                    {toInitials(teacher.fullName)}
                                  </span>
                                  <span className="max-w-[14rem] truncate" title={teacherName}>
                                    {teacherName}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted">
                                <span
                                  className="inline-block max-w-[9rem] truncate align-middle"
                                  title={teacher.employeeCode || teacher.id}
                                >
                                  {teacher.employeeCode || teacher.id}
                                </span>
                              </TableCell>
                              <TableCell>
                                <div
                                  role="group"
                                  aria-label={`Attendance status for ${teacherName}`}
                                  className="inline-flex items-center gap-1"
                                >
                                  {STATUS_OPTIONS.map((option) => (
                                    <button
                                      key={option.value}
                                      type="button"
                                      aria-pressed={status === option.value}
                                      disabled={saving || recordsLoading}
                                      onClick={() => setStatus(teacher.id, option.value)}
                                      className={cn(
                                        'inline-flex h-8 items-center justify-center rounded-md border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50',
                                        status === option.value
                                          ? option.active
                                          : cn(IDLE_BUTTON, option.idleHover)
                                      )}
                                    >
                                      {option.label}
                                    </button>
                                  ))}
                                </div>
                              </TableCell>
                              <TableCell className="pr-5">
                                <Input
                                  value={remarks[teacher.id] ?? ''}
                                  onChange={(e) => setRemark(teacher.id, e.target.value)}
                                  disabled={saving || recordsLoading}
                                  maxLength={500}
                                  placeholder="Add remark (optional)…"
                                  aria-label={`Remarks for ${teacherName}`}
                                  className="h-9 min-w-[14rem] text-xs"
                                />
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  <div className="space-y-2.5 p-4 lg:hidden">
                    {filteredTeachers.map((teacher) => {
                      const status = statuses[teacher.id];
                      const teacherName = teacher.fullName || 'Unnamed teacher';
                      return (
                        <div
                          key={teacher.id}
                          className="rounded-xl border border-line bg-cream/40 p-3.5"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-xs font-semibold text-navy">
                              {toInitials(teacher.fullName)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-navy">
                                {teacherName}
                              </p>
                              <p className="truncate font-mono text-[11px] text-fk-muted">
                                {teacher.employeeCode || teacher.id}
                              </p>
                            </div>
                          </div>

                          <div
                            role="group"
                            aria-label={`Attendance status for ${teacherName}`}
                            className="mt-2.5 grid grid-cols-4 gap-1.5"
                          >
                            {STATUS_OPTIONS.map((option) => (
                              <button
                                key={option.value}
                                type="button"
                                title={option.label}
                                aria-label={option.label}
                                aria-pressed={status === option.value}
                                disabled={saving || recordsLoading}
                                onClick={() => setStatus(teacher.id, option.value)}
                                className={cn(
                                  'inline-flex min-h-[44px] items-center justify-center rounded-lg border text-sm font-semibold transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50',
                                  status === option.value
                                    ? option.active
                                    : cn(IDLE_BUTTON, option.idleHover)
                                )}
                              >
                                {option.shortLabel}
                              </button>
                            ))}
                          </div>

                          <Input
                            value={remarks[teacher.id] ?? ''}
                            onChange={(e) => setRemark(teacher.id, e.target.value)}
                            disabled={saving || recordsLoading}
                            maxLength={500}
                            placeholder="Add remark (optional)…"
                            aria-label={`Remarks for ${teacherName}`}
                            className="mt-2 sm:h-9"
                          />
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {!teachersLoading && teachers.length > 0 ? (
            <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 mx-auto w-full max-w-md rounded-2xl border border-fk-border bg-fk-surface/95 px-3 py-2.5 shadow-lg shadow-fk-footer/10 backdrop-blur lg:hidden">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1 text-xs font-medium text-fk-ink">
                  {hasChanges ? 'Unsaved changes' : savedAt ? 'All changes saved' : 'No changes'}
                  <span className="mt-0.5 block truncate text-[11px] font-normal text-fk-muted">
                    P {counts.PRESENT} · A {counts.ABSENT} · L {counts.LATE} · Lv {counts.LEAVE}
                    {counts.unmarked > 0 ? ` · Unmarked ${counts.unmarked}` : ''}
                  </span>
                </div>
                <Button
                  type="button"
                  onClick={handleSave}
                  disabled={saving || recordsLoading || !hasChanges}
                  size="md"
                  className="min-h-[44px] shrink-0 px-5"
                >
                  {saving ? 'Saving…' : 'Save'}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </PortalShell>
  );
}