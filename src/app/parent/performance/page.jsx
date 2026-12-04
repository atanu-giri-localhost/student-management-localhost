'use client';

import { useEffect, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ChildSwitcher } from '@/components/parent/child-switcher';
import { useSession } from '@/lib/auth/use-session';
import { useParentChildren, childId } from '@/lib/auth/use-parent-children';
import { apiFetch } from '@/lib/http/api-client';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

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
  const [remarks, setRemarks] = useState([]);
  const [remarkDateFilter, setRemarkDateFilter] = useState('');
  const [remarkCategoryFilter, setRemarkCategoryFilter] = useState('');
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
        const [resRes, remRes] = await Promise.all([
          apiFetch(`/api/v1/performance/students/${effectiveId}/results`),
          apiFetch(`/api/v1/performance/records?studentId=${encodeURIComponent(effectiveId)}&page=1&pageSize=50`),
        ]);
        if (!cancelled) {
          setResults(Array.isArray(resRes?.data?.results) ? resRes.data.results : []);
          setRemarks(Array.isArray(remRes?.data) ? remRes.data : []);
        }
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
        roleName="PARENT"
        roleLabel="Parent"
        pageTitle="Performance"
        activePath="/parent/performance"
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
      pageTitle="Performance"
      activePath="/parent/performance"
      userLabel={getSessionDisplayName(sessionData)}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">


        {childrenError ? <ErrorBanner title="Unable to load children" message={childrenError} /> : null}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
          <StatCard title="Daily Remarks" value={dataLoading ? '…' : String(remarks.length)} subtitle="From teachers" />
          <StatCard title="Examinations" value={dataLoading ? '…' : String(results.length)} subtitle="Published" />
          <StatCard title="Passed" value={dataLoading ? '…' : String(results.filter((r) => r.overallPassed).length)} subtitle="Overall" />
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
              <EmptyState variant="plain" title="No verified children" description="Contact the administration to link and verify your child's profile." />
            ) : (
              <>
                <ChildSwitcher items={children} value={effectiveId} onChange={setSelectedId} />
                {dataError ? (
                  <ErrorBanner title="Could not load performance" message={dataError} />
                ) : dataLoading ? (
                  <LoadingSkeleton rows={4} />
                ) : results.length === 0 ? (
                  <EmptyState variant="plain" title="No published results" description="Results will appear once examinations are published." />
                ) : (
                  <Table variant="default">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Examination</TableHead>
                        <TableHead className="text-right tabular-nums">Marks</TableHead>
                        <TableHead className="text-right tabular-nums">%</TableHead>
                        <TableHead>Grade</TableHead>
                        <TableHead>Result</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {results.map((r) => (
                        <TableRow key={r.examination?.id}>
                          <TableCell className="font-medium text-fk-ink ">
                            {r.examination?.name || '—'}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {r.totalMarksObtained} / {r.gradedMaxMarks}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {r.percentage ?? '—'}
                          </TableCell>
                          <TableCell>{r.grade?.gradeLabel || r.grade?.label || '—'}</TableCell>
                          <TableCell>
                            <Badge variant={r.overallPassed ? 'success' : r.incomplete ? 'warning' : 'danger'}>
                              {r.overallPassed ? 'PASS' : r.incomplete ? 'INCOMPLETE' : 'FAIL'}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {children.length > 0 ? (
          <Card>
            <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div>
                <CardTitle>Daily Teacher Remarks</CardTitle>
                <CardDescription>Daily feedback and class evaluations shared by your child&apos;s teachers.</CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  type="date"
                  aria-label="Filter remarks by date"
                  value={remarkDateFilter}
                  onChange={(e) => setRemarkDateFilter(e.target.value)}
                  className="h-8 w-40 text-xs"
                />
                <Select
                  aria-label="Filter remarks by category"
                  value={remarkCategoryFilter}
                  onChange={(e) => setRemarkCategoryFilter(e.target.value)}
                  className="h-8 w-36 text-xs"
                >
                  <option value="">All Categories</option>
                  <option value="GENERAL">GENERAL</option>
                  <option value="CLASSWORK">CLASSWORK</option>
                  <option value="HOMEWORK">HOMEWORK</option>
                  <option value="CLASS_TEST">CLASS_TEST</option>
                </Select>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {dataLoading ? (
                <div className="p-4"><LoadingSkeleton rows={3} /></div>
              ) : (() => {
                const filteredRemarks = remarks.filter((rec) => {
                  if (remarkDateFilter && rec.evaluationDate !== remarkDateFilter) return false;
                  if (remarkCategoryFilter && rec.category !== remarkCategoryFilter) return false;
                  return true;
                });
                if (filteredRemarks.length === 0) {
                  return (
                    <div className="p-4">
                      <EmptyState variant="plain" title="No daily remarks match" description="Teacher remarks for your child will appear here." />
                    </div>
                  );
                }
                return (
                <Table variant="default">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Teacher</TableHead>
                      <TableHead>Subject</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right tabular-nums">Marks</TableHead>
                      <TableHead>Remark</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRemarks.map((rec) => (
                      <TableRow key={rec.id}>
                        <TableCell className="font-mono text-xs text-fk-muted">{rec.evaluationDate || '—'}</TableCell>
                        <TableCell className="font-medium text-fk-ink">{rec.teacherName || 'Teacher'}</TableCell>
                        <TableCell className="text-xs text-fk-muted">{rec.subjectName || 'General'}</TableCell>
                        <TableCell><Badge variant="default">{rec.category}</Badge></TableCell>
                        <TableCell className="text-right tabular-nums">
                          {rec.marksObtained === null || rec.marksObtained === undefined
                            ? '—'
                            : `${rec.marksObtained} / ${rec.maxMarks ?? '—'}`}
                        </TableCell>
                        <TableCell className="text-fk-ink">{rec.remarks || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                );
              })()}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </PortalShell>
  );
}