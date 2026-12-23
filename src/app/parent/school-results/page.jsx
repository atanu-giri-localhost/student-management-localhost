'use client';

import { useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { ChildSwitcher } from '@/components/parent/child-switcher';
import {
  SCHOOL_RESULT_TERM_OPTIONS,
  SchoolResultsView,
} from '@/components/performance/school-results-view';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { childId, useParentChildren } from '@/lib/auth/use-parent-children';
import { useSession } from '@/lib/auth/use-session';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

export default function ParentSchoolResultsPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'parent' });

  const isAuthorized = hasAnyRole(sessionData, ['PARENT']);
  const {
    children,
    loading: childrenLoading,
    errorMsg: childrenError,
  } = useParentChildren(isAuthorized);

  const [selectedId, setSelectedId] = useState('');
  const [termFilter, setTermFilter] = useState('');

  const effectiveId = selectedId || (children.length > 0 ? childId(children[0]) : '');

  const list = usePaginatedList(
    isAuthorized && effectiveId ? '/api/v1/school-results' : null,
    {
      pageSize: 20,
      filters: {
        studentId: effectiveId || undefined,
        termType: termFilter || undefined,
      },
    }
  );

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
        roleName="PARENT"
        roleLabel="Parent"
        pageTitle="School Results"
        activePath="/parent/school-results"
        userLabel={getSessionDisplayName(sessionData)}
        onLogout={handleLogout}
        assignedRoles={sessionData.assignedRoles}
        activeRole={sessionData.activeRole}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['PARENT']}
          targetPortalKey="parent"
          targetPortalLabel="Parent"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Parent privileges are required to view this portal."
        />
      </PortalShell>
    );
  }

  return (
    <PortalShell
      roleName="PARENT"
      roleLabel="Parent"
      pageTitle="School Results"
      activePath="/parent/school-results"
      userLabel={getSessionDisplayName(sessionData)}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        {childrenError ? <ErrorBanner title="Unable to load children" message={childrenError} /> : null}

        <Card className="min-w-0">
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>School Exam Results</CardTitle>
            <CardDescription>
              Select a verified child to review their external school exam marks.
            </CardDescription>
          </CardHeader>

          {childrenLoading ? (
            <CardContent className="p-4">
              <LoadingSkeleton rows={3} />
            </CardContent>
          ) : children.length === 0 ? (
            <CardContent className="p-4">
              <EmptyState
                variant="plain"
                title="No verified children"
                description="Contact the administration to link and verify your child's profile."
              />
            </CardContent>
          ) : (
            <>
              <ListControls
                filters={
                  <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-end">
                    <ChildSwitcher items={children} value={effectiveId} onChange={setSelectedId} />
                    <div className="space-y-1.5">
                      <Label htmlFor="parent-sr-term">Term</Label>
                      <Select
                        id="parent-sr-term"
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
                    </div>
                  </div>
                }
                activeFilterCount={termFilter ? 1 : 0}
                onClearFilters={() => setTermFilter('')}
                page={list.page}
                totalPages={list.totalPages}
                total={list.total}
                pageSize={list.pageSize}
                onPageChange={list.setPage}
                loading={list.loading}
                showPagination={false}
              />

              <CardContent className="p-0">
                <SchoolResultsView
                  items={list.data}
                  loading={list.loading}
                  error={list.errorMsg}
                  onRetry={list.reload}
                  showStudentColumn={false}
                  emptyTitle="No school results yet"
                  emptyDescription={
                    termFilter
                      ? 'No school results match the selected term.'
                      : 'School examination marks for this child will appear here once recorded.'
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
                  loading={list.loading}
                />
              </div>
            </>
          )}
        </Card>
      </div>
    </PortalShell>
  );
}
