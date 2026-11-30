'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import {
  StudentSessionSelector,
  useStudentSessions,
} from '@/components/student/student-session-selector';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';
import { cn } from '@/lib/utils';

function statusBadgeVariant(status) {
  if (status === 'PRESENT') return 'success';
  if (status === 'ABSENT') return 'danger';
  if (status === 'LATE') return 'warning';
  return 'default';
}

const CALENDAR_STATUS_STYLES = {
  PRESENT: 'bg-fk-green/10 text-fk-green  ',
  ABSENT: 'bg-fk-danger/10 text-fk-danger  ',
  LEAVE: 'bg-fk-gold/10 text-fk-gold  ',
  LATE: 'bg-fk-blue/10 text-fk-blue  ',
};

function buildAttendanceMonth(records) {
  const byDate = new Map();
  for (const rec of records) {
    const date = rec.attendanceDate || rec.date;
    if (!date) continue;
    const existing = byDate.get(date);
    if (!existing || (existing.registerType !== 'DAILY' && rec.registerType === 'DAILY')) {
      byDate.set(date, { status: rec.status, registerType: rec.registerType || 'DAILY' });
    }
  }

  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];

  for (let i = 0; i < firstDay; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const entry = byDate.get(dateStr);
    cells.push({ day, dateStr, status: entry?.status ?? null });
  }

  return {
    label: today.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    cells,
  };
}

function AttendanceCalendar({ records }) {
  const { label, cells } = buildAttendanceMonth(records);
  const weekdays = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  return (
    <Card>
      <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
        <CardTitle>{label}</CardTitle>
        <CardDescription className="hidden sm:block">
          Monthly attendance calendar (current month).
        </CardDescription>
      </CardHeader>
      <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase text-fk-muted ">
          {weekdays.map((d, i) => (
            <div key={`${d}-${i}`} className="py-1">{d}</div>
          ))}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {cells.map((cell, idx) =>
            cell ? (
              <div
                key={cell.dateStr}
                title={cell.status ? `${cell.dateStr}: ${cell.status}` : cell.dateStr}
                className={cn(
                  'flex h-8 sm:h-9 lg:h-10 items-center justify-center rounded-md text-xs font-medium',
                  cell.status
                    ? CALENDAR_STATUS_STYLES[cell.status] || 'bg-fk-canvas text-fk-muted  '
                    : 'text-fk-muted '
                )}
              >
                {cell.day}
              </div>
            ) : (
              <div key={`empty-${idx}`} />
            )
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function StudentAttendancePage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'student' });
  const [records, setRecords] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const isAuthorized = hasAnyRole(sessionData, ['STUDENT']);
  const studentId = sessionData?.profiles?.studentId || null;
  const {
    enrollments,
    selectedSessionId,
    setSelectedSessionId,
    selectedEnrollment,
  } = useStudentSessions(studentId, Boolean(sessionData && isAuthorized));

  useEffect(() => {
    if (!sessionData || !isAuthorized || !studentId) return;

    let cancelled = false;
    async function loadAttendance() {
      setDataLoading(true);
      setDataError('');
      try {
        const sessionParam = selectedSessionId
          ? `&academicSessionId=${encodeURIComponent(selectedSessionId)}`
          : '';
        const res = await apiFetch(
          `/api/v1/attendance/students/${studentId}?page=1&pageSize=25${sessionParam}`
        );
        if (!cancelled) {
          setRecords(Array.isArray(res?.data) ? res.data : []);
        }
      } catch (err) {
        if (!cancelled) {
          setDataError(err?.message || 'Unable to load attendance history.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    loadAttendance();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized, studentId, selectedSessionId]);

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

  if (!isAuthorized) {
    return (
      <PortalShell
        roleName="STUDENT"
        roleLabel="Student"
        pageTitle="Attendance"
        activePath="/student/attendance"
        userLabel={sessionData.user.phoneNormalized}
        onLogout={handleLogout}
        assignedRoles={sessionData.assignedRoles}
        activeRole={sessionData.activeRole}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['STUDENT']}
          targetPortalKey="student"
          targetPortalLabel="Student"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Student privileges are required to view this page."
        />
      </PortalShell>
    );
  }

  const presentCount = records.filter((r) => r.status === 'PRESENT').length;
  const absentCount = records.filter((r) => r.status === 'ABSENT').length;

  return (
    <PortalShell
      roleName="STUDENT"
      roleLabel="Student"
      pageTitle="Attendance"
      activePath="/student/attendance"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader
          title="Attendance"
          description="Daily and period attendance records."
          className="hidden sm:flex"
        />

        <StudentSessionSelector
          enrollments={enrollments}
          selectedSessionId={selectedSessionId}
          onChange={setSelectedSessionId}
          selectedEnrollment={selectedEnrollment}
        />

        {dataError ? <ErrorBanner title="Attendance unavailable" message={dataError} /> : null}

        {!studentId ? (
          <EmptyState
            title="No student profile linked"
            description="An active student profile is required to view attendance records."
          />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
              <div className="rounded-xl border border-fk-border bg-fk-surface p-2.5 sm:p-4  ">
                <p className="text-[11px] font-medium uppercase tracking-wider text-fk-muted sm:text-xs ">
                  Total
                </p>
                <p className="mt-1 text-lg font-bold tracking-tight text-fk-ink sm:mt-2 sm:text-3xl ">
                  {dataLoading ? '...' : String(records.length)}
                </p>
              </div>
              <div className="rounded-xl border border-fk-border bg-fk-surface p-2.5 sm:p-4  ">
                <p className="text-[11px] font-medium uppercase tracking-wider text-fk-muted sm:text-xs ">
                  Present
                </p>
                <p className="mt-1 text-lg font-bold tracking-tight text-fk-ink sm:mt-2 sm:text-3xl ">
                  {dataLoading ? '...' : String(presentCount)}
                </p>
              </div>
              <div className="rounded-xl border border-fk-border bg-fk-surface p-2.5 sm:p-4  ">
                <p className="text-[11px] font-medium uppercase tracking-wider text-fk-muted sm:text-xs ">
                  Absent
                </p>
                <p className="mt-1 text-lg font-bold tracking-tight text-fk-ink sm:mt-2 sm:text-3xl ">
                  {dataLoading ? '...' : String(absentCount)}
                </p>
              </div>
            </div>

            <div className="space-y-3.5 sm:space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
              <AttendanceCalendar records={records} />

              <Card>
                <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                  <CardTitle>Attendance Log</CardTitle>
                  <CardDescription className="hidden sm:block">Your attendance history.</CardDescription>
                </CardHeader>
                <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
                  {dataLoading ? (
                    <LoadingSkeleton rows={4} />
                  ) : records.length === 0 ? (
                    <EmptyState
                      variant="plain"
                      title="No attendance records"
                      description="No attendance entries have been recorded yet."
                    />
                  ) : (
                    <div className="space-y-2">
                      {records.map((rec) => (
                        <div
                          key={rec.id || `${rec.attendanceDate}-${rec.registerType}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-fk-border px-3 py-2 text-sm "
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-fk-ink ">
                              {rec.attendanceDate || rec.date || 'Date'}
                            </p>
                            <p className="truncate text-xs text-fk-muted ">
                              {rec.registerType || 'DAILY'}
                              {rec.periodNumber ? ` • Period ${rec.periodNumber}` : ''}
                              {rec.remarks ? ` • ${rec.remarks}` : ''}
                            </p>
                          </div>
                          <Badge variant={statusBadgeVariant(rec.status)} className="shrink-0">
                            {rec.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </PortalShell>
  );
}
