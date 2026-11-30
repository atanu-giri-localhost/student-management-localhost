'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

export default function StudentDashboardPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'student' });
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [examResults, setExamResults] = useState([]);
  const [timetableSlots, setTimetableSlots] = useState([]);

  const isAuthorized = hasAnyRole(sessionData, ['STUDENT']);
  const studentId = sessionData?.profiles?.studentId || null;

  useEffect(() => {
    if (!sessionData || !isAuthorized || !studentId) return;

    let cancelled = false;
    async function loadStudentDashboard() {
      setDataLoading(true);
      setDataError('');
      const [attRes, resRes, ttRes] = await Promise.allSettled([
        apiFetch(`/api/v1/attendance/students/${studentId}?page=1&pageSize=25`),
        apiFetch(`/api/v1/performance/students/${studentId}/results`),
        apiFetch(`/api/v1/timetable/student/${studentId}`),
      ]);

      if (cancelled) return;
      if (attRes.status === 'fulfilled') {
        setAttendanceRecords(Array.isArray(attRes.value?.data) ? attRes.value.data : []);
      }
      if (resRes.status === 'fulfilled') {
        const rawResults = resRes.value?.data?.results ?? resRes.value?.data;
        setExamResults(Array.isArray(rawResults) ? rawResults : []);
      }
      if (ttRes.status === 'fulfilled') {
        const rawSlots = ttRes.value?.data?.slots ?? ttRes.value?.data;
        setTimetableSlots(Array.isArray(rawSlots) ? rawSlots : []);
      }
      if ([attRes, resRes, ttRes].every((r) => r.status === 'rejected')) {
        setDataError('Unable to load student portal summary.');
      }
      setDataLoading(false);
    }

    loadStudentDashboard();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized, studentId]);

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
        pageTitle="Student Dashboard"
        activePath="/student/dashboard"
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
          restrictedMessage="Student privileges are required to view this portal."
        />
      </PortalShell>
    );
  }

  const presentCount = attendanceRecords.filter((r) => r.status === 'PRESENT').length;

  return (
    <PortalShell
      roleName="STUDENT"
      roleLabel="Student"
      pageTitle="Student Dashboard"
      activePath="/student/dashboard"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader
          className="hidden sm:flex"
          title="Student Dashboard"
          description="View your attendance, performance, published exam results, and weekly timetable."
        />

        {dataError ? <ErrorBanner title="Data unavailable" message={dataError} /> : null}

        {!studentId ? (
          <EmptyState
            title="No student profile linked"
            description="Your account does not have an active student profile linked yet."
          />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 sm:gap-4 lg:hidden">
              <Card className="p-2.5 sm:p-4">
                <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:text-xs">
                  Attendance
                </p>
                <p className="mt-1 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
                  {dataLoading ? '...' : `${presentCount}/${attendanceRecords.length}`}
                </p>
                <p className="mt-1 hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
                  Recent present entries
                </p>
              </Card>
              <Card className="p-2.5 sm:p-4">
                <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:text-xs">
                  Exams
                </p>
                <p className="mt-1 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
                  {dataLoading ? '...' : String(examResults.length)}
                </p>
                <p className="mt-1 hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
                  Available result sheets
                </p>
              </Card>
              <Card className="p-2.5 sm:p-4">
                <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:text-xs">
                  Timetable
                </p>
                <p className="mt-1 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
                  {dataLoading ? '...' : String(timetableSlots.length)}
                </p>
                <p className="mt-1 hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
                  Scheduled class periods
                </p>
              </Card>
            </div>

            <div className="hidden lg:grid lg:grid-cols-3 lg:gap-4">
              <StatCard
                title="Attendance"
                value={dataLoading ? '...' : `${presentCount}/${attendanceRecords.length}`}
                subtitle="Recent present entries"
              />
              <StatCard
                title="Exams"
                value={dataLoading ? '...' : String(examResults.length)}
                subtitle="Available result sheets"
              />
              <StatCard
                title="Timetable"
                value={dataLoading ? '...' : String(timetableSlots.length)}
                subtitle="Scheduled class periods"
              />
            </div>

            <div className="grid gap-3.5 sm:gap-4 lg:grid-cols-2 lg:gap-6">
              <Card>
                <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                  <CardTitle>Recent Attendance</CardTitle>
                  <CardDescription className="hidden sm:block">
                    Latest attendance entries.
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
                  {dataLoading ? (
                    <LoadingSkeleton rows={3} />
                  ) : attendanceRecords.length === 0 ? (
                    <EmptyState
                      variant="plain"
                      title="No attendance records yet"
                      description="Attendance entries will appear once your class register is marked."
                    />
                  ) : (
                    <div className="space-y-2">
                      {attendanceRecords.slice(0, 5).map((rec) => (
                        <div
                          key={rec.id || `${rec.attendanceDate}-${rec.registerType}`}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800"
                        >
                          <span className="text-slate-700 dark:text-slate-300">
                            {rec.attendanceDate || rec.date || 'Session'}
                          </span>
                          <Badge variant={rec.status === 'PRESENT' ? 'success' : 'warning'}>
                            {rec.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="hidden lg:block">
                <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                  <CardTitle>Portal Sections</CardTitle>
                  <CardDescription>Navigate to detailed academic views</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2.5">
                  {[
                    { label: 'Profile', href: '/student/profile' },
                    { label: 'Attendance', href: '/student/attendance' },
                    { label: 'Performance', href: '/student/performance' },
                    { label: 'Exam Results', href: '/student/results' },
                    { label: 'Timetable', href: '/student/timetable' },
                  ].map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/40 dark:hover:text-blue-300"
                    >
                      {item.label}
                    </Link>
                  ))}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </PortalShell>
  );
}
