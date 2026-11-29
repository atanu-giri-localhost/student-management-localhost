'use client';

import { useEffect, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChildSwitcher } from '@/components/parent/child-switcher';
import { useSession } from '@/lib/auth/use-session';
import { useParentChildren, childId } from '@/lib/auth/use-parent-children';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

export default function ParentPerformancePage() {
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
  const { children, loading: childrenLoading, errorMsg: childrenError } = useParentChildren(isAuthorized);

  const [selectedId, setSelectedId] = useState('');
  const [results, setResults] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const effectiveId = selectedId || (children.length > 0 ? childId(children[0]) : '');

  useEffect(() => {
    if (!isAuthorized || !effectiveId) return;
    let cancelled = false;
    async function load() {
      setDataLoading(true);
      setDataError('');
      try {
        const res = await apiFetch(`/api/v1/performance/students/${effectiveId}/results`);
        if (!cancelled) setResults(Array.isArray(res?.data?.results) ? res.data.results : []);
      } catch (err) {
        if (!cancelled) setDataError(err?.message || 'Unable to load performance.');
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [isAuthorized, effectiveId]);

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
        roleName="PARENT"
        roleLabel="Parent"
        pageTitle="Performance"
        activePath="/parent/performance"
        userLabel={sessionData.user.phoneNormalized}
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
      pageTitle="Performance"
      activePath="/parent/performance"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6">
        <SectionHeader className="hidden sm:flex" title="Performance" description="Published examination performance for your verified children." />

        {childrenError ? <ErrorBanner title="Unable to load children" message={childrenError} /> : null}

        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <StatCard title="Examinations" value={dataLoading ? '…' : String(results.length)} subtitle="Published" />
          <StatCard title="Passed" value={dataLoading ? '…' : String(results.filter((r) => r.overallPassed).length)} subtitle="Overall" />
          <StatCard title="Source" value="D1" subtitle="DB_PERFORMANCE" />
        </div>

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Performance Summary</CardTitle>
            <CardDescription>Select a child to view their published results.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
            {childrenLoading ? (
              <LoadingSkeleton rows={2} />
            ) : children.length === 0 ? (
              <EmptyState title="No verified children" description="Contact the administration to link and verify your child's profile." />
            ) : (
              <>
                <ChildSwitcher items={children} value={effectiveId} onChange={setSelectedId} />
                {dataError ? (
                  <ErrorBanner title="Could not load performance" message={dataError} />
                ) : dataLoading ? (
                  <LoadingSkeleton rows={4} />
                ) : results.length === 0 ? (
                  <EmptyState title="No published results" description="Results will appear once examinations are published." />
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Examination</th>
                          <th className="px-4 py-3">Marks</th>
                          <th className="px-4 py-3">%</th>
                          <th className="px-4 py-3">Grade</th>
                          <th className="px-4 py-3">Result</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {results.map((r) => (
                          <tr key={r.examination?.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{r.examination?.name || '—'}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{r.totalMarksObtained} / {r.gradedMaxMarks}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{r.percentage ?? '—'}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{r.grade?.gradeLabel || r.grade?.label || '—'}</td>
                            <td className="px-4 py-3">
                              <Badge variant={r.overallPassed ? 'success' : r.incomplete ? 'warning' : 'danger'}>
                                {r.overallPassed ? 'PASS' : r.incomplete ? 'INCOMPLETE' : 'FAIL'}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}