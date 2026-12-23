'use client';

import { useEffect, useMemo, useState } from 'react';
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
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

export default function TeacherSchoolResultsPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'teacher' });

  const isAuthorized = hasAnyRole(sessionData, ['TEACHER']);

  const [assignments, setAssignments] = useState([]);
  const [assignmentsLoading, setAssignmentsLoading] = useState(false);
  const [assignmentsError, setAssignmentsError] = useState('');

  const [selectedClassId, setSelectedClassId] = useState('');
  const [termFilter, setTermFilter] = useState('');

  useEffect(() => {
    if (!sessionData || !isAuthorized) return undefined;

    let cancelled = false;
    async function loadAssignments() {
      setAssignmentsLoading(true);
      setAssignmentsError('');
      try {
        const res = await apiFetch('/api/v1/teachers/me/assignments');
        if (!cancelled) {
          setAssignments(Array.isArray(res?.data) ? res.data : []);
        }
      } catch (err) {
        if (!cancelled) {
          setAssignments([]);
          setAssignmentsError(err?.message || 'Unable to load your class assignments.');
        }
      } finally {
        if (!cancelled) {
          setAssignmentsLoading(false);
        }
      }
    }

    loadAssignments();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized]);

  const uniqueClasses = useMemo(() => {
    const map = new Map();
    for (const assignment of assignments) {
      if (!assignment?.classId) continue;
      const existing = map.get(assignment.classId);
      const isClassTeacher = assignment.responsibilityCategory === 'CLASS_TEACHER';
      if (!existing) {
        const baseName = assignment.className || assignment.classId;
        const label = assignment.classSection
          ? `${baseName} - ${assignment.classSection}`
          : baseName;
        map.set(assignment.classId, {
          classId: assignment.classId,
          label,
          isClassTeacher,
        });
      } else if (isClassTeacher) {
        existing.isClassTeacher = true;
      }
    }
    return [...map.values()];
  }, [assignments]);

  const effectiveClassId = selectedClassId || uniqueClasses[0]?.classId || '';
  const selectedClassMeta = uniqueClasses.find((c) => c.classId === effectiveClassId) || null;

  const list = usePaginatedList(
    isAuthorized && effectiveClassId ? '/api/v1/school-results' : null,
    {
      search: true,
      pageSize: 20,
      filters: {
        classId: effectiveClassId || undefined,
        termType: termFilter || undefined,
      },
    }
  );

  const activeFilterCount = (termFilter ? 1 : 0) + (list.searchInput.trim() ? 1 : 0);

  function handleClearFilters() {
    setTermFilter('');
    list.setSearchInput('');
  }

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
        pageTitle="School Results"
        activePath="/teacher/school-results"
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
      pageTitle="School Results"
      activePath="/teacher/school-results"
      userLabel={getSessionDisplayName(sessionData)}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        {assignmentsError ? (
          <ErrorBanner title="Assignments unavailable" message={assignmentsError} />
        ) : null}

        <Card className="min-w-0">
          <CardHeader className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
            <div className="min-w-0">
              <CardTitle>Class School Results</CardTitle>
              <CardDescription>
                Read-only view of external school exam marks for your assigned classes.
              </CardDescription>
            </div>
            {selectedClassMeta ? (
              <Badge
                variant={selectedClassMeta.isClassTeacher ? 'primary' : 'default'}
                className="shrink-0 self-start sm:self-auto"
              >
                {selectedClassMeta.isClassTeacher ? 'Class Teacher' : 'Regular Teacher'}
              </Badge>
            ) : null}
          </CardHeader>

          {assignmentsLoading ? (
            <CardContent className="p-4">
              <LoadingSkeleton rows={3} />
            </CardContent>
          ) : uniqueClasses.length === 0 ? (
            <CardContent className="p-4">
              <EmptyState
                variant="plain"
                title="No assigned classes"
                description="Ask administration to assign you to a class before viewing school results."
              />
            </CardContent>
          ) : (
            <>
              <ListControls
                filters={
                  <>
                    <div className="space-y-1.5 sm:w-56">
                      <Label htmlFor="teacher-sr-class" className="sr-only">
                        Assigned class
                      </Label>
                      <Select
                        id="teacher-sr-class"
                        value={effectiveClassId}
                        onChange={(e) => setSelectedClassId(e.target.value)}
                        className="h-9 w-full"
                        aria-label="Select assigned class"
                      >
                        {uniqueClasses.map((cls) => (
                          <option key={cls.classId} value={cls.classId}>
                            {cls.label} ({cls.isClassTeacher ? 'Class Teacher' : 'Regular Teacher'})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <Select
                      value={termFilter}
                      onChange={(e) => setTermFilter(e.target.value)}
                      className="h-9 w-full sm:w-40"
                      aria-label="Filter by term type"
                    >
                      <option value="">All Terms</option>
                      {SCHOOL_RESULT_TERM_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </>
                }
                searchInput={list.searchInput}
                onSearchChange={list.setSearchInput}
                searchPlaceholder="Search student, school, or exam…"
                activeFilterCount={activeFilterCount}
                onClearFilters={handleClearFilters}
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
                  showStudentColumn
                  emptyTitle="No school results found"
                  emptyDescription={
                    activeFilterCount > 0
                      ? 'Try clearing your search or term filter.'
                      : 'School examination marks for students in this class will appear here once recorded.'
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
