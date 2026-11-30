'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';
import { cn } from '@/lib/utils';

const TODAY = new Date().toISOString().slice(0, 10);

const STATUS_OPTIONS = [
  { value: 'PRESENT', label: 'P', title: 'Present', active: 'border-emerald-600 bg-emerald-600 text-white' },
  { value: 'ABSENT', label: 'A', title: 'Absent', active: 'border-rose-600 bg-rose-600 text-white' },
  { value: 'LATE', label: 'L', title: 'Late', active: 'border-amber-500 bg-amber-500 text-white' },
  { value: 'LEAVE', label: 'Lv', title: 'Leave', active: 'border-purple-600 bg-purple-600 text-white' },
];

const IDLE_BUTTON =
  'border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800';

function toInitials(name) {
  if (!name || typeof name !== 'string') return '?';
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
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
  const [attendanceDate, setAttendanceDate] = useState(TODAY);
  const [statuses, setStatuses] = useState({});
  const [remarks, setRemarks] = useState({});
  const [hasChanges, setHasChanges] = useState(false);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedAt, setSavedAt] = useState('');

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

  const loadRecords = useCallback(async () => {
    setRecordsLoading(true);
    setErrorMsg('');
    try {
      const res = await apiFetch(
        `/api/v1/attendance/teachers?fromDate=${encodeURIComponent(attendanceDate)}&toDate=${encodeURIComponent(attendanceDate)}&pageSize=100`
      );
      const rows = Array.isArray(res?.data) ? res.data : [];
      const nextStatuses = {};
      const nextRemarks = {};
      for (const row of rows) {
        nextStatuses[row.teacherProfileId] = row.status;
        if (row.remarks) nextRemarks[row.teacherProfileId] = row.remarks;
      }
      setStatuses(nextStatuses);
      setRemarks(nextRemarks);
      setHasChanges(false);
      setSavedAt(rows.length > 0 ? attendanceDate : '');
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to load teacher attendance.');
    } finally {
      setRecordsLoading(false);
    }
  }, [attendanceDate]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadRecords();
  }, [loadRecords]);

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

  function setStatus(teacherId, status) {
    if (saving) return;
    setStatuses((prev) => ({ ...prev, [teacherId]: status }));
    setHasChanges(true);
  }

  function setRemark(teacherId, value) {
    if (saving) return;
    setRemarks((prev) => ({ ...prev, [teacherId]: value }));
    setHasChanges(true);
  }

  function markAll(status) {
    if (saving || teachers.length === 0) return;
    const next = {};
    for (const teacher of teachers) {
      next[teacher.id] = status;
    }
    setStatuses(next);
    setHasChanges(true);
  }

  async function handleSave() {
    if (saving || !hasChanges) return;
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
    if (records.length === 0) return;

    setSaving(true);
    setErrorMsg('');
    try {
      await apiFetch('/api/v1/attendance/teachers', {
        method: 'POST',
        body: { attendanceDate, records },
      });
      setHasChanges(false);
      setSavedAt(attendanceDate);
      await loadRecords();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to save teacher attendance.');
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
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Teacher attendance administration is restricted to institute administrators."
        />
      ) : (
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <SectionHeader
            title="Teacher Attendance"
            description="Mark and review daily attendance for teaching staff."
            className="mb-0 hidden flex-1 border-b-0 pb-0 sm:flex"
          />

          {teachersError ? <ErrorBanner title="Unable to load teachers" message={teachersError} /> : null}
          {errorMsg ? <ErrorBanner title="Attendance error" message={errorMsg} /> : null}

          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            <StatCard title="Teachers" value={teachersLoading ? '…' : String(teachers.length)} subtitle="Active" />
            <StatCard
              title="Present"
              value={recordsLoading ? '…' : String(counts.PRESENT + counts.LATE)}
              subtitle="On time or late"
            />
            <StatCard
              title="Unmarked"
              value={recordsLoading ? '…' : String(counts.unmarked)}
              subtitle="Needs marking"
            />
          </div>

          <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>Mark Teacher Attendance</CardTitle>
              <CardDescription className="hidden sm:block">
                Select a date, mark each teacher, then save. Saving again on the same date updates the existing records.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
              <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="ta-date">Attendance Date</Label>
                  <Input
                    id="ta-date"
                    type="date"
                    value={attendanceDate}
                    onChange={(e) => setAttendanceDate(e.target.value)}
                    className="h-11 sm:h-9"
                  />
                </div>
                <div className="flex items-end">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {savedAt && !hasChanges
                      ? `Saved for ${savedAt}.`
                      : hasChanges
                        ? 'Unsaved changes.'
                        : 'No changes yet.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => markAll('PRESENT')}
                  disabled={saving || teachersLoading || teachers.length === 0}
                  className="h-11 sm:h-9"
                >
                  All Present
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => markAll('ABSENT')}
                  disabled={saving || teachersLoading || teachers.length === 0}
                  className="h-11 sm:h-9"
                >
                  All Absent
                </Button>
              </div>

              {teachersLoading ? (
                <LoadingSkeleton rows={4} />
              ) : teachers.length === 0 ? (
                <EmptyState
                  variant="plain"
                  title="No active teachers"
                  description="Add active teacher profiles in the Teachers module before marking attendance."
                />
              ) : (
                <div className="space-y-2">
                  {teachers.map((teacher) => {
                    const status = statuses[teacher.id];
                    return (
                      <div
                        key={teacher.id}
                        className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900"
                      >
                        <div className="flex items-center gap-2">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-sm font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            {toInitials(teacher.fullName)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                              {teacher.fullName || 'Unnamed teacher'}
                            </p>
                            <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {teacher.employeeCode || teacher.id}
                            </p>
                          </div>
                          {status ? (
                            <Badge
                              variant={
                                status === 'PRESENT'
                                  ? 'success'
                                  : status === 'ABSENT'
                                    ? 'danger'
                                    : status === 'LATE'
                                      ? 'warning'
                                      : 'default'
                              }
                            >
                              {status}
                            </Badge>
                          ) : null}
                        </div>

                        <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                          {STATUS_OPTIONS.map((option) => (
                            <button
                              key={option.value}
                              type="button"
                              title={option.title}
                              aria-label={option.title}
                              aria-pressed={status === option.value}
                              disabled={saving || recordsLoading}
                              onClick={() => setStatus(teacher.id, option.value)}
                              className={cn(
                                'inline-flex h-11 items-center justify-center rounded-lg border text-sm font-semibold transition-all duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50',
                                status === option.value ? option.active : IDLE_BUTTON
                              )}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>

                        <Input
                          value={remarks[teacher.id] ?? ''}
                          onChange={(e) => setRemark(teacher.id, e.target.value)}
                          disabled={saving || recordsLoading}
                          maxLength={500}
                          placeholder="Add remark (optional)…"
                          aria-label={`Remarks for ${teacher.fullName || 'teacher'}`}
                          className="mt-2 h-10 text-sm"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-md rounded-2xl border border-slate-200 bg-white/95 px-3 py-2.5 shadow-lg shadow-slate-900/10 backdrop-blur sm:static sm:inset-auto sm:mx-0 sm:max-w-none sm:rounded-xl sm:bg-white sm:shadow-none sm:backdrop-blur-none dark:border-slate-700 dark:bg-slate-900/95 dark:shadow-black/40 sm:dark:bg-slate-900">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                {hasChanges ? 'Unsaved changes' : savedAt ? 'All changes saved' : 'No changes'}
                <span className="mt-0.5 block truncate text-[11px] font-normal text-slate-500 dark:text-slate-400">
                  P {counts.PRESENT} · A {counts.ABSENT} · L {counts.LATE} · Lv {counts.LEAVE}
                  {counts.unmarked > 0 ? ` · Unmarked ${counts.unmarked}` : ''}
                </span>
              </div>
              <Button onClick={handleSave} disabled={saving || !hasChanges} className="h-11 shrink-0 px-5 sm:h-9">
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  );
}