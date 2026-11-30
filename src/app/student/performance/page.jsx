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

export default function StudentPerformancePage() {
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
    async function loadPerformance() {
      setDataLoading(true);
      setDataError('');
      try {
        const sessionParam = selectedSessionId
          ? `&academicSessionId=${encodeURIComponent(selectedSessionId)}`
          : '';
        const res = await apiFetch(
          `/api/v1/performance/records?studentId=${encodeURIComponent(studentId)}&page=1&pageSize=25${sessionParam}`
        );
        if (!cancelled) {
          setRecords(Array.isArray(res?.data) ? res.data : []);
        }
      } catch (err) {
        if (!cancelled) {
          setDataError(err?.message || 'Unable to load performance records.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    loadPerformance();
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
        pageTitle="Performance"
        activePath="/student/performance"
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
      pageTitle="Performance"
      activePath="/student/performance"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader
          title="Performance"
          description="Daily academic performance evaluations and teacher feedback."
          className="hidden sm:flex"
        />

        <StudentSessionSelector
          enrollments={enrollments}
          selectedSessionId={selectedSessionId}
          onChange={setSelectedSessionId}
          selectedEnrollment={selectedEnrollment}
        />

        {dataError ? <ErrorBanner title="Performance unavailable" message={dataError} /> : null}

        {!studentId ? (
          <EmptyState
            title="No student profile linked"
            description="An active student profile is required to view performance records."
          />
        ) : (
          <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>Performance Evaluations</CardTitle>
              <CardDescription className="hidden sm:block">
                Test scores and remarks from your teachers.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
              {dataLoading ? (
                <LoadingSkeleton rows={4} />
              ) : records.length === 0 ? (
                <EmptyState
                  variant="plain"
                  title="No performance records yet"
                  description="Evaluations will appear here once recorded by your teachers."
                />
              ) : (
                <div className="space-y-2 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
                  {records.map((item) => {
                    const rawDate = item.evaluationDate || item.recordedDate || item.createdAt;
                    const displayDate = rawDate ? String(rawDate).slice(0, 10) : '';
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-fk-border px-3 py-2 text-sm  lg:gap-3 lg:px-4 lg:py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-fk-ink ">
                            {item.category || item.recordType || item.metricName || 'Evaluation'}
                          </p>
                          <p className="truncate text-xs text-fk-muted ">
                            {displayDate}
                            {item.remarks ? `${displayDate ? ' • ' : ''}${item.remarks}` : ''}
                          </p>
                        </div>
                        <Badge variant="info" className="shrink-0">
                          {item.marksObtained !== null && item.marksObtained !== undefined
                            ? `${item.marksObtained}/${item.maxMarks ?? '—'}`
                            : item.score !== undefined && item.maxScore !== undefined
                              ? `${item.score}/${item.maxScore}`
                              : item.rating || 'Recorded'}
                        </Badge>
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
