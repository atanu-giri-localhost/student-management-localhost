'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { ReportCardView } from '@/components/performance/report-card-view';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

export default function StudentResultsPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'student' });
  const [results, setResults] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const isAuthorized = hasAnyRole(sessionData, ['STUDENT']);
  const studentId = sessionData?.profiles?.studentId || null;

  useEffect(() => {
    if (!sessionData || !isAuthorized || !studentId) return;

    let cancelled = false;
    async function loadResults() {
      setDataLoading(true);
      setDataError('');
      try {
        const res = await apiFetch(`/api/v1/performance/students/${studentId}/results`);
        if (!cancelled) {
          const rawResults = res?.data?.results ?? res?.data;
          setResults(Array.isArray(rawResults) ? rawResults : []);
        }
      } catch (err) {
        if (!cancelled) {
          setDataError(err?.message || 'Unable to load published exam results.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    loadResults();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized, studentId]);

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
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
        roleName="STUDENT"
        roleLabel="Student"
        pageTitle="Exam Results"
        activePath="/student/results"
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
      pageTitle="Exam Results"
      activePath="/student/results"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-6">
        <SectionHeader
          title="Exam Results"
          description="Published examination results."
        />

        {dataError ? <ErrorBanner title="Results unavailable" message={dataError} /> : null}

        {!studentId ? (
          <EmptyState
            title="No student profile linked"
            description="An active student profile is required to view exam results."
          />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Published Examinations</CardTitle>
              <CardDescription>Only published examination results are visible to students.</CardDescription>
            </CardHeader>
            <CardContent>
              {dataLoading ? (
                <LoadingSkeleton rows={4} />
              ) : results.length === 0 ? (
                <EmptyState
                  title="No published results yet"
                  description="Published exam marks and grades will appear here once released."
                />
              ) : (
                <div className="space-y-4">
                  {results.map((item, idx) => (
                    <ReportCardView
                      key={item.id || item.examination?.id || item.examinationId || idx}
                      result={item}
                      studentName={sessionData.user?.fullName || sessionData.user?.phoneNormalized}
                      studentMeta={{
                        fullName: sessionData.user?.fullName,
                        admissionNumber: item.admissionNumber ?? undefined,
                        rollNumber: item.rollNumber ?? undefined,
                      }}
                      sessionName={item.sessionName ?? undefined}
                      classLabel={item.classLabel ?? undefined}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </PortalShell>
  );
}
