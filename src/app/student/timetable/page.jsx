'use client';

import { useEffect, useMemo, useState } from 'react';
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
import { WeeklyMatrix } from '@/components/timetable/weekly-matrix';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function getDefaultDayOfWeek() {
  const jsDay = new Date().getDay();
  return jsDay >= 1 && jsDay <= 6 ? jsDay : 1;
}

export default function StudentTimetablePage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'student' });
  const [slots, setSlots] = useState([]);
  const [selectedDay, setSelectedDay] = useState(getDefaultDayOfWeek);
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
    async function loadTimetable() {
      setDataLoading(true);
      setDataError('');
      try {
        const sessionParam = selectedSessionId
          ? `?academicSessionId=${encodeURIComponent(selectedSessionId)}`
          : '';
        const res = await apiFetch(`/api/v1/timetable/student/${studentId}${sessionParam}`);
        if (!cancelled) {
          const rawSlots = res?.data?.slots ?? res?.data;
          setSlots(Array.isArray(rawSlots) ? rawSlots : []);
        }
      } catch (err) {
        if (!cancelled) {
          setDataError(err?.message || 'Unable to load weekly timetable.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    loadTimetable();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized, studentId, selectedSessionId]);

  const scheduleMap = useMemo(() => {
    const map = {};
    for (const slot of slots) {
      const dayLabel = DAY_NAMES[slot.dayOfWeek];
      if (!dayLabel) continue;
      map[`${dayLabel}-${slot.periodNumber}`] = {
        subject: slot.subject?.name || slot.subjectName || slot.subjectId,
        room: slot.roomName || slot.roomId || undefined,
        teacher: `${slot.startTime}–${slot.endTime}`,
      };
    }
    return map;
  }, [slots]);

  const hasSunday = useMemo(
    () => slots.some((slot) => Number(slot.dayOfWeek) === 7),
    [slots]
  );

  const activeDays = useMemo(
    () => (hasSunday ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6]),
    [hasSunday]
  );

  const resolvedSelectedDay = !hasSunday && selectedDay === 7 ? 1 : selectedDay;

  const daySlots = useMemo(
    () =>
      slots
        .filter((slot) => Number(slot.dayOfWeek) === resolvedSelectedDay)
        .sort((a, b) => Number(a.periodNumber || 0) - Number(b.periodNumber || 0)),
    [slots, resolvedSelectedDay]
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

  if (!isAuthorized) {
    return (
      <PortalShell
        roleName="STUDENT"
        roleLabel="Student"
        pageTitle="Timetable"
        activePath="/student/timetable"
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

  return (
    <PortalShell
      roleName="STUDENT"
      roleLabel="Student"
      pageTitle="Timetable"
      activePath="/student/timetable"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader
          title="Timetable"
          description="Your weekly class timetable."
          className="hidden sm:flex"
        />

        <StudentSessionSelector
          enrollments={enrollments}
          selectedSessionId={selectedSessionId}
          onChange={setSelectedSessionId}
          selectedEnrollment={selectedEnrollment}
        />

        {dataError ? <ErrorBanner title="Timetable unavailable" message={dataError} /> : null}

        {!studentId ? (
          <EmptyState
            title="No student profile linked"
            description="An active student profile is required to view your class timetable."
          />
        ) : dataLoading ? (
          <LoadingSkeleton rows={5} />
        ) : slots.length === 0 ? (
          <EmptyState
            title="No timetable slots scheduled"
            description="Your class timetable has not been published yet."
          />
        ) : (
          <>
            <div className="md:hidden space-y-3">
              <div
                role="tablist"
                aria-label="Select day of week"
                className={`grid gap-1 rounded-xl border border-fk-border bg-fk-canvas p-1   ${
                  hasSunday ? 'grid-cols-7' : 'grid-cols-6'
                }`}
              >
                {activeDays.map((dayNum) => {
                  const isActive = resolvedSelectedDay === dayNum;
                  return (
                    <button
                      key={dayNum}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setSelectedDay(dayNum)}
                      className={`rounded-lg py-1.5 text-center text-xs font-medium transition-colors ${
                        isActive
                          ? 'bg-fk-blue text-white shadow-sm '
                          : 'text-fk-muted hover:bg-fk-surface hover:text-fk-ink   '
                      }`}
                    >
                      {DAY_NAMES[dayNum]}
                    </button>
                  );
                })}
              </div>

              {daySlots.length === 0 ? (
                <div className="rounded-xl border border-dashed border-fk-border bg-fk-surface px-4 py-6 text-center text-xs text-fk-muted   ">
                  No classes scheduled for {DAY_NAMES[resolvedSelectedDay]}.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {daySlots.map((slot, idx) => {
                    const subjectLabel = slot.subject?.name || slot.subjectName || slot.subjectId || 'Subject';
                    const timeRange =
                      slot.startTime && slot.endTime
                        ? `${slot.startTime}–${slot.endTime}`
                        : slot.startTime || null;
                    const roomLabel = slot.roomName || slot.roomId || null;
                    const teacherLabel = slot.teacher?.fullName || slot.teacherName || null;

                    return (
                      <div
                        key={slot.id || `${slot.dayOfWeek}-${slot.periodNumber}-${idx}`}
                        className="rounded-xl border border-fk-border bg-fk-surface p-3 shadow-sm  "
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="inline-flex shrink-0 items-center rounded-md bg-fk-blue/10 px-2 py-0.5 font-mono text-xs font-semibold text-fk-blue-hover  ">
                              P{slot.periodNumber}
                            </span>
                            <span className="truncate text-sm font-semibold text-fk-ink ">
                              {subjectLabel}
                            </span>
                          </div>
                          {timeRange ? (
                            <span className="shrink-0 font-mono text-xs text-fk-muted ">
                              {timeRange}
                            </span>
                          ) : null}
                        </div>
                        {roomLabel || teacherLabel ? (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-fk-muted ">
                            {teacherLabel ? <span>{teacherLabel}</span> : null}
                            {roomLabel ? <span>Room: {roomLabel}</span> : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <Card className="hidden md:block">
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Weekly Schedule</CardTitle>
                <CardDescription>Your weekly class schedule.</CardDescription>
              </CardHeader>
              <CardContent>
                <WeeklyMatrix schedule={scheduleMap} />
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </PortalShell>
  );
}
