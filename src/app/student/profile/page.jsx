'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { useStudentSessions } from '@/components/student/student-session-selector';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

export default function StudentProfilePage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'student' });
  const [profile, setProfile] = useState(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const isAuthorized = hasAnyRole(sessionData, ['STUDENT']);
  const studentId = sessionData?.profiles?.studentId || null;
  const { enrollments } = useStudentSessions(studentId, Boolean(sessionData && isAuthorized));

  useEffect(() => {
    if (!sessionData || !isAuthorized || !studentId) return;

    let cancelled = false;
    async function loadProfile() {
      setDataLoading(true);
      setDataError('');
      try {
        const res = await apiFetch(`/api/v1/students/${studentId}`);
        if (!cancelled) {
          setProfile(res?.data ?? null);
        }
      } catch (err) {
        if (!cancelled) {
          setDataError(err?.message || 'Unable to load student profile.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    loadProfile();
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
        pageTitle="Student Profile"
        activePath="/student/profile"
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
      pageTitle="Student Profile"
      activePath="/student/profile"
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
          title="Student Profile"
          description="Your institutional student record, enrollment details, and linked guardians."
        />

        {dataError ? <ErrorBanner title="Profile unavailable" message={dataError} /> : null}

        {!studentId ? (
          <EmptyState
            title="No student profile linked"
            description="Contact administration to link your user account to a student record."
          />
        ) : dataLoading ? (
          <LoadingSkeleton rows={4} />
        ) : !profile ? (
          <EmptyState
            title="Profile not found"
            description="No student record details were returned."
          />
        ) : (
          <div className="space-y-3.5 sm:space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
            <Card className="p-3.5 sm:p-5 lg:p-6">
              <div className="flex items-center gap-3 sm:gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-fk-blue bg-fk-blue/10 text-sm font-semibold text-fk-blue-hover    sm:h-12 sm:w-12 sm:text-base">
                  {(profile.fullName || 'S')
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part[0]?.toUpperCase() || '')
                    .join('') || 'S'}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-base font-semibold text-fk-ink  sm:text-lg">
                      {profile.fullName || '—'}
                    </h2>
                    <Badge
                      variant={
                        !profile.lifecycleStatus || profile.lifecycleStatus === 'ACTIVE'
                          ? 'success'
                          : 'warning'
                      }
                    >
                      {profile.lifecycleStatus || 'ACTIVE'}
                    </Badge>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-fk-muted  sm:text-sm">
                    <span>Admission: {profile.admissionNumber || '—'}</span>
                    <span>{sessionData.user.phoneNormalized}</span>
                  </div>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Academic & Personal Details</CardTitle>
                <CardDescription className="hidden sm:block">
                  Your enrolled academic and personal details.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
                <dl className="divide-y divide-fk-border text-sm  sm:grid sm:grid-cols-2 sm:gap-4 lg:gap-5 sm:divide-y-0">
                  <div className="flex items-center justify-between gap-3 py-2 sm:block sm:py-0">
                    <dt className="text-fk-muted ">DOB</dt>
                    <dd className="text-right font-medium text-fk-ink  sm:mt-0.5 sm:text-left">
                      {profile.dateOfBirth || '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2 sm:block sm:py-0">
                    <dt className="text-fk-muted ">Gender</dt>
                    <dd className="text-right font-medium text-fk-ink  sm:mt-0.5 sm:text-left">
                      {profile.gender || '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2 sm:block sm:py-0">
                    <dt className="text-fk-muted ">Admission Date</dt>
                    <dd className="text-right font-medium text-fk-ink  sm:mt-0.5 sm:text-left">
                      {profile.admissionDate || '—'}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3 py-2 sm:block sm:py-0">
                    <dt className="shrink-0 text-fk-muted ">Address</dt>
                    <dd className="break-words text-right font-medium text-fk-ink  sm:mt-0.5 sm:text-left">
                      {profile.residentialAddress || '—'}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Academic &amp; Enrollment History</CardTitle>
                <CardDescription className="hidden sm:block">
                  Your current and previous academic session enrollments, classes, and roll numbers.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {enrollments.length === 0 ? (
                  <div className="px-3.5 py-4 text-xs text-fk-muted">
                    No enrollment history found.
                  </div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-fk-border bg-fk-surface text-xs font-semibold text-fk-muted">
                        <tr>
                          <th className="px-4 py-2.5">Academic Session</th>
                          <th className="px-4 py-2.5">Class</th>
                          <th className="px-4 py-2.5">Roll Number</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5">Dates</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-fk-border">
                        {enrollments.map((e) => (
                          <tr key={e.id}>
                            <td className="px-4 py-2.5 font-medium text-fk-ink">
                              {e.sessionName}
                            </td>
                            <td className="px-4 py-2.5 text-fk-ink">
                              {e.classLabel}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs text-fk-ink">
                              {e.rollNumber || '—'}
                            </td>
                            <td className="px-4 py-2.5">
                              <Badge variant={e.enrollmentStatus === 'ACTIVE' ? 'success' : 'default'}>
                                {e.enrollmentStatus}
                              </Badge>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs text-fk-muted">
                              {e.startDate || '—'} → {e.endDate || 'Present'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </PortalShell>
  );
}
