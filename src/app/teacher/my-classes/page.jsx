'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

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
        pageTitle="My Classes"
        activePath="/teacher/my-classes"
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
      userLabel={getSessionDisplayName(sessionData)}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        {dataError ? <ErrorBanner title="Unable to load classes" message={dataError} /> : null}

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Assigned Classes &amp; Subjects</CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Your permissions differ by class role — Class Teachers manage examinations, daily attendance, and daily marks; Regular Teachers record daily marks and period attendance.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {dataLoading ? (
              <LoadingSkeleton rows={3} />
            ) : assignments.length === 0 ? (
              <EmptyState
                variant="plain"
                title="No assignments"
                description="No active class or subject assignments are linked to your profile for the active session."
              />
            ) : (
              <div className="space-y-2.5">
                {assignments.map((item) => {
                  const isClassTeacher = item.responsibilityCategory === 'CLASS_TEACHER';
                  const classTitle = `${item.className || item.classId}${
                    item.classSection ? ` - ${item.classSection}` : ''
                  }`;
                  const subjectTitle = item.subjectName || item.subjectId;

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 rounded-lg border border-fk-border px-3.5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-fk-ink">
                            {classTitle} — {subjectTitle}
                          </span>
                          <Badge variant={isClassTeacher ? 'primary' : 'default'}>
                            {isClassTeacher ? 'Class Teacher' : 'Regular Teacher'}
                          </Badge>
                        </div>
                        <p className="text-xs text-fk-muted">
                          {isClassTeacher
                            ? 'Full exam control, daily attendance & daily marks'
                            : 'Daily marks & period attendance'}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Link
                          href={isClassTeacher ? '/teacher/examinations' : '/teacher/performance'}
                          className="inline-flex h-8 items-center rounded-md border border-fk-border bg-fk-surface px-3 text-xs font-medium text-fk-ink transition-colors hover:bg-fk-canvas"
                        >
                          {isClassTeacher ? 'Exam Control' : 'Daily Marks'}
                        </Link>
                      </div>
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
