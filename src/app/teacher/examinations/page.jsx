'use client';

import { useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { useSession } from '@/lib/auth/use-session';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { hasAnyRole } from '@/lib/portals';

export default function TeacherExaminationsPage() {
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
  const [filters, setFilters] = useState({ isPublished: '' });
  const list = usePaginatedList(isAuthorized ? '/api/v1/examinations' : null, {
    pageSize: 25,
    filters,
  });
  const exams = list.data;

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
        <ErrorBanner title="Session check failed" message={errorMsg || 'Please sign in again.'} onRetry={handleRetry} />
      </PageContainer>
    );
  }

  if (!isAuthorized) {
    return (
      <PortalShell
        roleName="TEACHER"
        roleLabel="Teacher"
        pageTitle="Examinations"
        activePath="/teacher/examinations"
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
      pageTitle="Examinations"
      activePath="/teacher/examinations"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader className="hidden sm:flex" title="Examinations" description="Examinations scheduled for the active session." />

        <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-2">
          <StatCard title="Total" value={list.loading ? '—' : list.total} subtitle="Examinations" />
          <StatCard title="Loaded" value={list.loading ? '—' : exams.length} subtitle="On this page" />
        </div>

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Examination Schedule</CardTitle>
          </CardHeader>
          <ListControls
            filters={
              <Select
                value={filters.isPublished}
                onChange={(e) => setFilters((f) => ({ ...f, isPublished: e.target.value }))}
                className="h-9 w-full sm:w-44"
                aria-label="Filter by publish state"
              >
                <option value="">Any state</option>
                <option value="true">Published</option>
                <option value="false">Unpublished</option>
              </Select>
            }
            page={list.page}
            totalPages={list.totalPages}
            total={list.total}
            pageSize={list.pageSize}
            onPageChange={list.setPage}
            loading={list.loading}
            showPagination={false}
          />
          <CardContent className="p-0">
            {list.loading ? (
              <div className="p-4"><LoadingSkeleton rows={4} /></div>
            ) : list.errorMsg ? (
              <div className="p-4"><ErrorBanner title="Could not load examinations" message={list.errorMsg} onRetry={list.reload} /></div>
            ) : exams.length === 0 ? (
              <div className="p-4"><EmptyState variant="plain" title="No examinations" description="Examinations will appear here once scheduled." /></div>
            ) : (
              <Table variant="plain">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Start</TableHead>
                    <TableHead>End</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {exams.map((exam) => (
                    <TableRow key={exam.id}>
                      <TableCell className="font-medium text-slate-900 dark:text-slate-100">{exam.name}</TableCell>
                      <TableCell>{exam.examType}</TableCell>
                      <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">{exam.startDate || '—'}</TableCell>
                      <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">{exam.endDate || '—'}</TableCell>
                      <TableCell><Badge variant={exam.isPublished ? 'success' : 'default'}>{exam.isPublished ? 'PUBLISHED' : 'DRAFT'}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
          <div className="border-t border-slate-100 px-4 py-3 lg:px-5 dark:border-slate-700">
            <ListPagination
              page={list.page}
              totalPages={list.totalPages}
              total={list.total}
              pageSize={list.pageSize}
              onPageChange={list.setPage}
              loading={list.loading}
            />
          </div>
        </Card>
      </div>
    </PortalShell>
  );
}