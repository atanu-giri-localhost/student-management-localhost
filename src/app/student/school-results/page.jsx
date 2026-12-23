'use client';

import { useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import {
  SCHOOL_RESULT_TERM_OPTIONS,
  SchoolResultsView,
} from '@/components/performance/school-results-view';
import {
  StudentSessionSelector,
  useStudentSessions,
} from '@/components/student/student-session-selector';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

export default function StudentSchoolResultsPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'student' });

  const [termFilter, setTermFilter] = useState('');

  const isAuthorized = hasAnyRole(sessionData, ['STUDENT']);
  const studentId = sessionData?.profiles?.studentId || null;

  const {
    enrollments,
    selectedSessionId,
    setSelectedSessionId,
    selectedEnrollment,
    loading: sessionsLoading,
  } = useStudentSessions(studentId, Boolean(sessionData && isAuthorized));

  const listPath =
    isAuthorized && studentId && !sessionsLoading ? '/api/v1/school-results' : null;

  const list = usePaginatedList(listPath, {
    pageSize: 20,
    filters: {
      academicSessionId: selectedSessionId || undefined,
      termType: termFilter || undefined,
    },
  });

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
        pageTitle="School Results"
        activePath="/student/school-results"
        userLabel={getSessionDisplayName(sessionData)}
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
      pageTitle="School Results"
      activePath="/student/school-results"
      userLabel={getSessionDisplayName(sessionData)}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <StudentSessionSelector
          enrollments={enrollments}
          selectedSessionId={selectedSessionId}
          onChange={setSelectedSessionId}
          selectedEnrollment={selectedEnrollment}
        />

        {!studentId ? (
          <EmptyState
            title="No student profile linked"
            description="An active student profile is required to view school results."
          />
        ) : (
          <Card className="min-w-0">
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>School Exam Results</CardTitle>
              <CardDescription>
                View your external school exam marks recorded by the coaching administration.
              </CardDescription>
            </CardHeader>

            <ListControls
              filters={
                <Select
                  value={termFilter}
                  onChange={(e) => setTermFilter(e.target.value)}
                  className="h-9 w-full sm:w-44"
                  aria-label="Filter by term type"
                >
                  <option value="">All Terms</option>
                  {SCHOOL_RESULT_TERM_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              }
              activeFilterCount={termFilter ? 1 : 0}
              onClearFilters={() => setTermFilter('')}
              page={list.page}
              totalPages={list.totalPages}
              total={list.total}
              pageSize={list.pageSize}
              onPageChange={list.setPage}
              loading={sessionsLoading || list.loading}
              showPagination={false}
            />

            <CardContent className="p-0">
              <SchoolResultsView
                items={list.data}
                loading={sessionsLoading || list.loading}
                error={list.errorMsg}
                onRetry={list.reload}
                showStudentColumn={false}
                emptyTitle="No school results yet"
                emptyDescription={
                  termFilter
                    ? 'No school results match the selected term.'
                    : 'Your school examination marks will appear here once recorded by the administration.'
                }
              />
            </CardContent>

            <div className="border-t border-fk-border px-4 py-3 lg:px-5">
              <ListPagination
                page={list.page}
                totalPages={list.totalPages}
                total={list.total}
                pageSize={list.pageSize}
                onPageChange={list.setPage}
                loading={sessionsLoading || list.loading}
              />
            </div>
          </Card>
        )}
      </div>
    </PortalShell>
  );
}
