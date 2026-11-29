'use client';

import { useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { ListControls } from '@/components/layout/list-controls';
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
      <div className="space-y-3.5 sm:space-y-6">
        <SectionHeader className="hidden sm:flex" title="Examinations" description="Examinations scheduled for the active session." />

        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <StatCard title="Total" value={list.loading ? '—' : list.total} subtitle="Examinations" />
          <StatCard title="Loaded" value={list.loading ? '—' : exams.length} subtitle="On this page" />
          <StatCard title="Source" value="D1" subtitle="DB_PERFORMANCE" />
        </div>

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Examination Schedule</CardTitle>
            <CardDescription>Loaded from GET /api/v1/examinations</CardDescription>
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
          />
          <CardContent className="p-0">
            {list.loading ? (
              <div className="p-4"><LoadingSkeleton rows={4} /></div>
            ) : list.errorMsg ? (
              <div className="p-4"><ErrorBanner title="Could not load examinations" message={list.errorMsg} onRetry={list.reload} /></div>
            ) : exams.length === 0 ? (
              <div className="p-4"><EmptyState title="No examinations" description="Examinations will appear here once scheduled." /></div>
            ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-full border-collapse text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Start</th>
                      <th className="px-4 py-3">End</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {exams.map((exam) => (
                      <tr key={exam.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{exam.name}</td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{exam.examType}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{exam.startDate || '—'}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{exam.endDate || '—'}</td>
                        <td className="px-4 py-3"><Badge variant={exam.isPublished ? 'success' : 'default'}>{exam.isPublished ? 'PUBLISHED' : 'DRAFT'}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}