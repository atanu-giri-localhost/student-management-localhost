'use client';

import { useEffect, useMemo, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ChildSwitcher } from '@/components/parent/child-switcher';
import { useSession } from '@/lib/auth/use-session';
import { useParentChildren, childId } from '@/lib/auth/use-parent-children';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const SUBJECT_STATUS_VARIANT = { PASS: 'success', FAIL: 'danger', ABSENT: 'warning', MISSING: 'default' };

export default function ParentExamResultsPage() {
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
  const [examId, setExamId] = useState('');
  const [subjectsCatalog, setSubjectsCatalog] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const effectiveId = selectedId || (children.length > 0 ? childId(children[0]) : '');

  useEffect(() => {
    if (!isAuthorized) return;
    let cancelled = false;
    async function loadSubjects() {
      try {
        const res = await apiFetch('/api/v1/subjects?pageSize=100');
        if (!cancelled && Array.isArray(res?.data)) {
          setSubjectsCatalog(res.data);
        }
      } catch {
        // Subject lookup is non-blocking; falls back to s.subjectName or s.subjectId.
      }
    }
    loadSubjects();
    return () => {
      cancelled = true;
    };
  }, [isAuthorized]);

  const subjectMap = useMemo(() => {
    const map = new Map();
    for (const subj of subjectsCatalog) {
      if (subj?.id) {
        map.set(subj.id, subj.name || subj.code || subj.id);
      }
    }
    return map;
  }, [subjectsCatalog]);

  useEffect(() => {
    if (!isAuthorized || !effectiveId) return;
    let cancelled = false;
    async function load() {
      setDataLoading(true);
      setDataError('');
      try {
        const res = await apiFetch(`/api/v1/performance/students/${effectiveId}/results`);
        if (!cancelled) {
          const list = Array.isArray(res?.data?.results) ? res.data.results : [];
          setResults(list);
          setExamId((prev) => (prev && list.some((r) => r.examination?.id === prev) ? prev : list[0]?.examination?.id || ''));
        }
      } catch (err) {
        if (!cancelled) setDataError(err?.message || 'Unable to load exam results.');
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
        pageTitle="Exam Results"
        activePath="/parent/exam-results"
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

  const active = results.find((r) => r.examination?.id === examId) || results[0] || null;
  const subjects = active?.subjects || [];

  return (
    <PortalShell
      roleName="PARENT"
      roleLabel="Parent"
      pageTitle="Exam Results"
      activePath="/parent/exam-results"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader className="hidden sm:flex" title="Exam Results" description="Subject-wise published examination results for your children." />

        {childrenError ? <ErrorBanner title="Unable to load children" message={childrenError} /> : null}

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Detailed Results</CardTitle>
            <CardDescription>Select a child and examination to view subject-wise marks.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
            {childrenLoading ? (
              <LoadingSkeleton rows={2} />
            ) : children.length === 0 ? (
              <EmptyState variant="plain" title="No verified children" description="Contact the administration to link and verify your child's profile." />
            ) : (
              <>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <ChildSwitcher items={children} value={effectiveId} onChange={setSelectedId} />
                  <div className="space-y-1.5">
                    <Label htmlFor="exam-select">Examination</Label>
                    <Select id="exam-select" value={examId} onChange={(e) => setExamId(e.target.value)} className="h-9 w-full sm:w-72" aria-label="Select examination">
                      {results.length === 0 ? <option value="">No published examinations</option> : null}
                      {results.map((r) => (
                        <option key={r.examination?.id} value={r.examination?.id}>
                          {r.examination?.name || 'Examination'}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {dataError ? (
                  <ErrorBanner title="Could not load results" message={dataError} />
                ) : dataLoading ? (
                  <LoadingSkeleton rows={4} />
                ) : !active ? (
                  <EmptyState variant="plain" title="No published results" description="Results will appear once examinations are published." />
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
                      <StatCard title="Obtained" value={active.totalMarksObtained} subtitle={`of ${active.gradedMaxMarks}`} />
                      <StatCard title="Percentage" value={active.percentage ?? '—'} subtitle="Rounded" />
                      <StatCard title="Grade" value={active.grade?.gradeLabel || active.grade?.label || '—'} subtitle="Overall" />
                      <StatCard title="Result" value={active.overallPassed ? 'PASS' : active.incomplete ? 'INCOMPLETE' : 'FAIL'} subtitle={active.absentCount ? `${active.absentCount} absent` : 'Published'} />
                    </div>
                    <Table variant="default">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Subject</TableHead>
                          <TableHead className="text-right tabular-nums">Marks</TableHead>
                          <TableHead className="text-right tabular-nums">Max</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {subjects.map((s) => {
                          const resolvedSubjectName = s.subjectName || subjectMap.get(s.subjectId);
                          return (
                            <TableRow key={s.examSubjectId}>
                              <TableCell
                                className={
                                  resolvedSubjectName
                                    ? 'font-medium text-slate-900 dark:text-slate-100'
                                    : 'font-mono text-xs text-slate-600 dark:text-slate-400'
                                }
                              >
                                {resolvedSubjectName || s.subjectId || '—'}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {s.marksObtained ?? '—'}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {s.maxMarks}
                              </TableCell>
                              <TableCell>
                                <Badge variant={SUBJECT_STATUS_VARIANT[s.status] || 'default'}>{s.status}</Badge>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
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