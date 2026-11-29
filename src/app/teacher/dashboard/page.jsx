'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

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

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6">
        <ErrorBanner
          title="Session check failed"
          message={errorMsg || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </main>
    );
  }

  if (!isAuthorized) {
    return (
      <PortalShell
        roleName="TEACHER"
        roleLabel="Teacher"
        pageTitle="Teacher Dashboard"
        activePath="/teacher/dashboard"
        userLabel={sessionData.user.phoneNormalized}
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
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6">
        <SectionHeader className="hidden sm:flex"
          title="Teacher Dashboard"
          description="View your assigned classes, attendance, performance records, and teaching schedule."
        />

        {dataError ? <ErrorBanner title="Unable to load teacher workspace" message={dataError} /> : null}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
          <StatCard
            title="Phone"
            value={sessionData.user.phoneNormalized}
            subtitle="Verified via WhatsApp OTP"
            className="hidden sm:block"
          />
          <StatCard
            title="Assigned Classes"
            value={dataLoading ? '...' : String(assignments.length)}
            subtitle="Active class-subject mappings"
          />
          <StatCard
            title="Weekly Slots"
            value={dataLoading ? '...' : String(slots.length)}
            subtitle="Scheduled timetable periods"
          />
        </div>

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Assigned Classes & Subjects</CardTitle>
            <CardDescription>Loaded from GET /api/v1/teachers/me/assignments</CardDescription>
          </CardHeader>
          <CardContent>
            {dataLoading ? (
              <LoadingSkeleton rows={3} />
            ) : assignments.length === 0 ? (
              <EmptyState
                title="No class assignments found"
                description="No active teacher assignments are linked to your profile yet."
              />
            ) : (
              <div className="space-y-2">
                {assignments.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800"
                  >
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {item.className || item.classId} — {item.subjectName || item.subjectId}
                    </span>
                    <Badge variant="info">
                      {item.responsibilityCategory || item.assignmentRole || 'REGULAR_TEACHER'}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}
