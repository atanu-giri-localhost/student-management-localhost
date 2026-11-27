'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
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
          description="Published examination results from DB_PERFORMANCE."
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
                <div className="space-y-2">
                  {results.map((item, idx) => {
                    const gradeLabel =
                      typeof item.grade === 'string'
                        ? item.grade
                        : item.grade?.gradeLabel || item.grade?.label || null;
                    const badgeLabel =
                      gradeLabel ||
                      (item.overallPassed !== undefined
                        ? item.overallPassed
                          ? 'PASS'
                          : item.incomplete
                            ? 'INCOMPLETE'
                            : 'FAIL'
                        : item.status || 'PUBLISHED');
                    const badgeVariant =
                      item.overallPassed === false
                        ? item.incomplete
                          ? 'warning'
                          : 'danger'
                        : 'success';

                    return (
                      <div
                        key={item.id || item.examination?.id || item.examinationId || idx}
                        className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800"
                      >
                        <div>
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {item.examination?.name || item.examinationName || item.subjectName || 'Examination'}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {item.totalMarksObtained !== undefined
                              ? `Marks: ${item.totalMarksObtained}/${item.gradedMaxMarks ?? '—'}${
                                  item.percentage !== null && item.percentage !== undefined
                                    ? ` (${item.percentage}%)`
                                    : ''
                                }`
                              : item.marksObtained !== undefined
                                ? `Marks: ${item.marksObtained}/${item.maxMarks ?? '—'}`
                                : 'Result published'}
                          </p>
                        </div>
                        <Badge variant={badgeVariant}>{badgeLabel}</Badge>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </PortalShell>
  );
}
