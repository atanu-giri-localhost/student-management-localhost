'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

export default function TeacherMyClassesPage() {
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
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const isAuthorized = hasAnyRole(sessionData, ['TEACHER']);

  useEffect(() => {
    if (!sessionData || !isAuthorized) return;
    let cancelled = false;
    async function load() {
      setDataLoading(true);
      setDataError('');
      try {
        const res = await apiFetch('/api/v1/teachers/me/assignments');
        if (!cancelled) setAssignments(Array.isArray(res?.data) ? res.data : []);
      } catch (err) {
        if (!cancelled) setDataError(err?.message || 'Unable to load your classes.');
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized]);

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
        <ErrorBanner title="Session check failed" message={errorMsg || 'Please sign in again.'} onRetry={handleRetry} />
      </main>
    );
  }

  if (!isAuthorized) {
    return (
      <PortalShell
        roleName="TEACHER"
        roleLabel="Teacher"
        pageTitle="My Classes"
        activePath="/teacher/my-classes"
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
          restrictedMessage="Teacher privileges are required to view this page."
        />
      </PortalShell>
    );
  }

  return (
    <PortalShell
      roleName="TEACHER"
      roleLabel="Teacher"
      pageTitle="My Classes"
      activePath="/teacher/my-classes"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6">
        <SectionHeader className="hidden sm:flex" title="My Classes" description="Active class and subject assignments for the current academic session." />

        {dataError ? <ErrorBanner title="Unable to load classes" message={dataError} /> : null}

        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <StatCard title="Assignments" value={dataLoading ? '…' : String(assignments.length)} subtitle="Active mappings" />
          <StatCard title="Source" value="D1" subtitle="DB_ACADEMICS" />
          <StatCard title="Scope" value="Session" subtitle="Active session" />
        </div>

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Assigned Classes &amp; Subjects</CardTitle>
            <CardDescription>Loaded from GET /api/v1/teachers/me/assignments</CardDescription>
          </CardHeader>
          <CardContent>
            {dataLoading ? (
              <LoadingSkeleton rows={3} />
            ) : assignments.length === 0 ? (
              <EmptyState title="No assignments" description="No active class or subject assignments are linked to your profile for the active session." />
            ) : (
              <div className="space-y-2">
                {assignments.map((item) => (
                  <div key={item.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {item.className || item.classId} — {item.subjectName || item.subjectId}
                    </span>
                    <div className="flex items-center gap-2">
                      <Badge variant="info">{item.responsibilityCategory || 'REGULAR_TEACHER'}</Badge>
                    </div>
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