'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { LatestNoticesCard } from '@/components/notices/latest-notices-card';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

export default function TeacherDashboardPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'teacher' });
  const [assignments, setAssignments] = useState([]);
  const [slots, setSlots] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const isAuthorized = hasAnyRole(sessionData, ['TEACHER']);
  const teacherProfileId = sessionData?.profiles?.teacherProfileId || null;

  useEffect(() => {
    if (!sessionData || !isAuthorized) return;

    let cancelled = false;
    async function loadTeacherData() {
      setDataLoading(true);
      setDataError('');
      try {
        const requests = [apiFetch('/api/v1/teachers/me/assignments')];
        if (teacherProfileId) {
          requests.push(apiFetch(`/api/v1/timetable/teacher/${teacherProfileId}`));
        }
        const [assignRes, timetableRes] = await Promise.allSettled(requests);
        if (cancelled) return;

        if (assignRes.status === 'fulfilled') {
          setAssignments(Array.isArray(assignRes.value?.data) ? assignRes.value.data : []);
        } else {
          setDataError(assignRes.reason?.message || 'Unable to load teacher assignments.');
        }
        if (timetableRes && timetableRes.status === 'fulfilled') {
          const rawSlots = timetableRes.value?.data?.slots ?? timetableRes.value?.data;
          setSlots(Array.isArray(rawSlots) ? rawSlots : []);
        }
      } catch (err) {
        if (!cancelled) {
          setDataError(err?.message || 'Unable to load teacher assignments.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    loadTeacherData();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized, teacherProfileId]);

  const roleBreakdown = useMemo(() => {
    const ctClasses = new Set();
    const allClasses = new Set();
    for (const a of assignments) {
      if (!a?.classId) continue;
      allClasses.add(a.classId);
      if (a.responsibilityCategory === 'CLASS_TEACHER') {
        ctClasses.add(a.classId);
      }
    }
    const regOnlyClasses = [...allClasses].filter((id) => !ctClasses.has(id));
    return {
      classTeacherCount: ctClasses.size,
      regularOnlyCount: regOnlyClasses.length,
    };
  }, [assignments]);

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
        roleName="TEACHER"
        roleLabel="Teacher"
        pageTitle="Teacher Dashboard"
        activePath="/teacher/dashboard"
        userLabel={getSessionDisplayName(sessionData)}
        onLogout={handleLogout}
        assignedRoles={sessionData.assignedRoles}
        activeRole={sessionData.activeRole}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['TEACHER']}
          targetPortalKey="teacher"
          targetPortalLabel="Teacher"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Teacher privileges are required to view this portal."
        />
      </PortalShell>
    );
  }

  return (
    <PortalShell
      roleName="TEACHER"
      roleLabel="Teacher"
      pageTitle="Teacher Dashboard"
      activePath="/teacher/dashboard"
      userLabel={getSessionDisplayName(sessionData)}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        {dataError ? <ErrorBanner title="Unable to load teacher workspace" message={dataError} /> : null}

        <StatStrip
          items={[
            { label: 'Assignments', value: dataLoading ? '...' : String(assignments.length), color: 'blue' },
            { label: 'Classes', value: dataLoading ? '...' : String(new Set(assignments.map((a) => a.classId)).size), color: 'ink' },
            { label: 'Subjects', value: dataLoading ? '...' : String(new Set(assignments.map((a) => a.subjectId)).size), color: 'ink' },
            { label: 'Weekly Slots', value: dataLoading ? '...' : String(slots.length), color: 'green' },
            { label: 'Days', value: dataLoading ? '...' : String(new Set(slots.map((s) => s.dayOfWeek)).size), color: 'orange' },
          ]}
        />

        {!dataLoading && assignments.length > 0 ? (
          <Card>
            <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div className="space-y-1">
                <CardTitle className="text-base">Responsibility Breakdown</CardTitle>
                <CardDescription className="text-xs sm:text-sm">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <Badge variant="primary">
                      Class Teacher: {roleBreakdown.classTeacherCount}{' '}
                      {roleBreakdown.classTeacherCount === 1 ? 'class' : 'classes'}
                    </Badge>
                    <Badge variant="default">
                      Regular Teacher: {roleBreakdown.regularOnlyCount}{' '}
                      {roleBreakdown.regularOnlyCount === 1 ? 'class' : 'classes'}
                    </Badge>
                  </span>
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {roleBreakdown.classTeacherCount > 0 ? (
                  <Link
                    href="/teacher/examinations"
                    className="inline-flex h-8 items-center rounded-md bg-fk-blue px-3 text-xs font-medium text-white transition-colors hover:bg-fk-blue-hover"
                  >
                    Class Exam Control
                  </Link>
                ) : null}
                <Link
                  href="/teacher/performance"
                  className="inline-flex h-8 items-center rounded-md border border-fk-border bg-fk-surface px-3 text-xs font-medium text-fk-ink transition-colors hover:bg-fk-canvas"
                >
                  Daily Marks
                </Link>
                <Link
                  href="/teacher/my-classes"
                  className="inline-flex h-8 items-center rounded-md border border-fk-border bg-fk-surface px-3 text-xs font-medium text-fk-ink transition-colors hover:bg-fk-canvas"
                >
                  My Classes
                </Link>
              </div>
            </CardHeader>
          </Card>
        ) : null}

        <LatestNoticesCard viewAllHref="/teacher/notices" />

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Assigned Classes &amp; Subjects</CardTitle>
          </CardHeader>
          <CardContent>
            {dataLoading ? (
              <LoadingSkeleton rows={3} />
            ) : assignments.length === 0 ? (
              <EmptyState
                variant="plain"
                title="No class assignments found"
                description="No active teacher assignments are linked to your profile yet."
              />
            ) : (
              <div className="space-y-2">
                {assignments.map((item) => {
                  const isClassTeacher = item.responsibilityCategory === 'CLASS_TEACHER';
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-1.5 rounded-lg border border-fk-border px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-fk-ink">
                          {item.className || item.classId}
                          {item.classSection ? ` - ${item.classSection}` : ''} —{' '}
                          {item.subjectName || item.subjectId}
                        </span>
                      </div>
                      <Badge variant={isClassTeacher ? 'primary' : 'default'}>
                        {isClassTeacher ? 'Class Teacher' : 'Regular Teacher'}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}
