'use client';

import { useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { useSession } from '@/lib/auth/use-session';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { ListControls } from '@/components/layout/list-controls';
import { hasAnyRole } from '@/lib/portals';

export default function AdminExaminationsPage() {
  const { sessionData, loading: sessionLoading, errorMsg: sessionError, switchingPortal, handleRetry, handleLogout, switchPortal } = useSession({ portalKey: 'admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);
  const [filters, setFilters] = useState({ isPublished: '' });
  const list = usePaginatedList(isAuthorized ? '/api/v1/examinations' : null, { pageSize: 25, filters });
  const exams = list.data;

  if (sessionLoading) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </main>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const published = exams.filter((e) => e.isPublished).length;
  const loading = list.loading;

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Examinations"
      activePath="/admin/examinations"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <PortalRoleGuard
        sessionData={sessionData}
        allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-6">
        <SectionHeader title="Examinations" description="Manage exams, marks entry, and result publication." />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard title="Total Exams" value={loading ? '—' : list.total} subtitle="All types" />
          <StatCard title="Published" value={loading ? '—' : published} subtitle="Results visible" />
          <StatCard title="Unpublished" value={loading ? '—' : exams.length - published} subtitle="Draft" />
          <StatCard title="Source" value="D1" subtitle="DB_PERFORMANCE" />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Exams</CardTitle>
            <CardDescription>Exam schedule and publication status.</CardDescription>
          </CardHeader>
          <ListControls
            filters={
              <Select
                value={filters.isPublished}
                onChange={(e) => setFilters((f) => ({ ...f, isPublished: e.target.value }))}
                className="h-9 w-full sm:w-40"
                aria-label="Filter by publication"
              >
                <option value="">All exams</option>
                <option value="true">Published</option>
                <option value="false">Draft</option>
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
            {loading ? (
              <div className="p-4"><LoadingSkeleton rows={4} /></div>
            ) : list.errorMsg ? (
              <div className="p-4"><ErrorBanner title="Could not load examinations" message={list.errorMsg} onRetry={list.reload} /></div>
            ) : exams.length === 0 ? (
              <div className="p-4"><EmptyState title="No examinations" description="Examinations will appear here once they are created." /></div>
            ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-full border-collapse text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Exam</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Start</th>
                      <th className="px-4 py-3">End</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {exams.map((e) => (
                      <tr key={e.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{e.name}</td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{e.examType}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{e.startDate || '—'}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{e.endDate || '—'}</td>
                        <td className="px-4 py-3"><Badge variant={e.isPublished ? 'success' : 'warning'}>{e.isPublished ? 'PUBLISHED' : 'DRAFT'}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      </PortalRoleGuard>
    </PortalShell>
  );
}