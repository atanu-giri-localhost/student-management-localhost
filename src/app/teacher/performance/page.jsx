'use client';

import { useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

const CATEGORIES = [
  { value: 'GENERAL', label: 'Daily Remark (General)' },
  { value: 'CLASSWORK', label: 'Classwork' },
  { value: 'HOMEWORK', label: 'Homework' },
  { value: 'CLASS_TEST', label: 'Class Test' },
];

export default function TeacherPerformancePage() {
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

  const list = usePaginatedList(isAuthorized ? '/api/v1/performance/records' : null, {
    pageSize: 25,
  });
  const records = list.data;

  const [assignments, setAssignments] = useState([]);
  const [assignmentsLoading, setAssignmentsLoading] = useState(false);

  const [selectedClassIdState, setSelectedClassId] = useState('');
  const [selectedSubjectIdState, setSelectedSubjectId] = useState('');
  const [evaluationDate, setEvaluationDate] = useState(() => todayIsoDate());
  const [category, setCategory] = useState('GENERAL');
  const [defaultMaxMarks, setDefaultMaxMarks] = useState('');

  const [roster, setRoster] = useState([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState('');

  // Map<enrollmentId, { remarks: string, marksObtained: string }>
  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');

  useEffect(() => {
    if (!sessionData || !isAuthorized) return;
    let cancelled = false;
    async function loadAssignments() {
      setAssignmentsLoading(true);
      try {
        const res = await apiFetch('/api/v1/teachers/me/assignments');
        if (!cancelled) {
          setAssignments(Array.isArray(res?.data) ? res.data : []);
        }
      } catch {
        if (!cancelled) setAssignments([]);
      } finally {
        if (!cancelled) setAssignmentsLoading(false);
      }
    }
    loadAssignments();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized]);

  const uniqueClasses = useMemo(() => {
    const map = new Map();
    for (const a of assignments) {
      if (!a.classId) continue;
      const existing = map.get(a.classId);
      const isClassTeacherRole = a.responsibilityCategory === 'CLASS_TEACHER';
      if (!existing) {
        map.set(a.classId, {
          classId: a.classId,
          className: `${a.className || a.classId}${a.classSection ? ` - ${a.classSection}` : ''}`,
          academicSessionId: a.academicSessionId,
          isClassTeacher: isClassTeacherRole,
        });
      } else if (isClassTeacherRole) {
        existing.isClassTeacher = true;
      }
    }
    return [...map.values()];
  }, [assignments]);

  const hasClassTeacherRole = useMemo(
    () => uniqueClasses.some((c) => c.isClassTeacher),
    [uniqueClasses]
  );

  const effectiveClassId = selectedClassIdState || uniqueClasses[0]?.classId || '';
  const selectedClassMeta = useMemo(
    () => uniqueClasses.find((c) => c.classId === effectiveClassId) || null,
    [uniqueClasses, effectiveClassId]
  );

  const subjectsForClass = useMemo(() => {
    if (!effectiveClassId) return [];
    const map = new Map();
    for (const a of assignments) {
      if (a.classId === effectiveClassId && a.subjectId && !map.has(a.subjectId)) {
        map.set(a.subjectId, {
          subjectId: a.subjectId,
          subjectName: a.subjectName || a.subjectId,
        });
      }
    }
    return [...map.values()];
  }, [assignments, effectiveClassId]);

  const effectiveSubjectId =
    selectedSubjectIdState === '__GENERAL__'
      ? ''
      : selectedSubjectIdState || subjectsForClass[0]?.subjectId || '';

  useEffect(() => {
    if (!isAuthorized || !effectiveClassId) return;
    let cancelled = false;
    async function loadRoster() {
      setRosterLoading(true);
      setRosterError('');
      try {
        const res = await apiFetch(
          `/api/v1/teachers/me/classes/${encodeURIComponent(effectiveClassId)}/roster?page=1&pageSize=100`
        );
        if (!cancelled) {
          const rows = Array.isArray(res?.data) ? res.data : [];
          setRoster(rows);
        }
      } catch (err) {
        if (!cancelled) {
          setRosterError(err?.message || 'Unable to load class roster.');
          setRoster([]);
        }
      } finally {
        if (!cancelled) setRosterLoading(false);
      }
    }
    loadRoster();
    return () => {
      cancelled = true;
    };
  }, [isAuthorized, effectiveClassId]);

  function updateDraft(enrollmentId, patch) {
    setDrafts((prev) => ({
      ...prev,
      [enrollmentId]: {
        remarks: prev[enrollmentId]?.remarks ?? '',
        marksObtained: prev[enrollmentId]?.marksObtained ?? '',
        ...patch,
      },
    }));
  }

  async function handleSaveDailyRemarks(event) {
    event.preventDefault();
    setSaveError('');
    setSaveSuccess('');

    const entries = [];
    for (const student of roster) {
      const draft = drafts[student.enrollmentId];
      const remarkText = String(draft?.remarks || '').trim();
      if (!remarkText) continue;

      const marksStr = String(draft?.marksObtained ?? '').trim();
      const maxStr = String(defaultMaxMarks ?? '').trim();
      entries.push({
        enrollmentId: student.enrollmentId,
        remarks: remarkText,
        marksObtained: marksStr !== '' ? Number(marksStr) : null,
        maxMarks: maxStr !== '' ? Number(maxStr) : null,
      });
    }

    if (entries.length === 0) {
      setSaveError('Enter a daily remark for at least one student before saving.');
      return;
    }

    setSaving(true);
    try {
      const classMeta = uniqueClasses.find((c) => c.classId === effectiveClassId);
      const res = await apiFetch('/api/v1/performance/records/bulk', {
        method: 'POST',
        body: JSON.stringify({
          classId: effectiveClassId,
          academicSessionId: classMeta?.academicSessionId || undefined,
          subjectId: effectiveSubjectId || null,
          evaluationDate,
          category,
          entries,
        }),
      });
      setSaveSuccess(`Saved daily remarks for ${res?.data?.count ?? entries.length} student(s).`);
      setDrafts({});
      list.reload();
    } catch (err) {
      setSaveError(err?.message || 'Unable to save daily remarks.');
    } finally {
      setSaving(false);
    }
  }

  const readyRemarksCount = roster.filter(
    (s) => String(drafts[s.enrollmentId]?.remarks || '').trim().length > 0
  ).length;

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
        pageTitle="Daily Marks & Remarks"
        activePath="/teacher/performance"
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
      pageTitle="Daily Marks & Remarks"
      activePath="/teacher/performance"
      userLabel={getSessionDisplayName(sessionData)}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader
          className="hidden sm:flex"
          title="Daily Marks & Remarks"
          description="Record daily marks, class test scores, and feedback for assigned class students. Saved entries are immediately visible to parents."
        />

        <div className="rounded-lg border border-fk-border bg-fk-canvas/70 px-3.5 py-2.5 text-xs text-fk-muted sm:text-sm">
          {hasClassTeacherRole ? (
            <>
              <Badge variant="primary" className="mr-2 align-middle">
                Class Teacher
              </Badge>
              You can view <strong className="text-fk-ink">all teachers&apos; daily remarks</strong>{' '}
              for your Class Teacher class(es), plus your own entries for any assigned subject or{' '}
              <strong className="text-fk-ink">General</strong>.
            </>
          ) : (
            <>
              <Badge variant="default" className="mr-2 align-middle">
                Regular Teacher
              </Badge>
              You manage and view your <strong className="text-fk-ink">own daily marks and remarks</strong>{' '}
              for your assigned subject(s) and <strong className="text-fk-ink">General</strong>. Formal exam control is managed by the Class Teacher.
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-3">
          <StatCard title="Assigned Classes" value={assignmentsLoading ? '—' : uniqueClasses.length} subtitle="Active session" />
          <StatCard title="Class Students" value={rosterLoading ? '—' : roster.length} subtitle="In selected class" />
          <StatCard
            title="Saved Entries"
            value={list.loading ? '—' : list.total}
            subtitle={hasClassTeacherRole ? 'Own + Class Teacher scope' : 'Recorded by you'}
          />
        </div>

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Give Daily Marks &amp; Remarks</CardTitle>
              {selectedClassMeta ? (
                <Badge variant={selectedClassMeta.isClassTeacher ? 'primary' : 'default'}>
                  {selectedClassMeta.isClassTeacher ? 'Class Teacher' : 'Regular Teacher'}
                </Badge>
              ) : null}
            </div>
            <CardDescription>
              Select an assigned class, subject (or General), and date, then enter daily marks and remarks for students. Parents can view these entries in their portal.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1.5">
                <Label htmlFor="dr-class">Assigned Class</Label>
                <Select
                  id="dr-class"
                  value={effectiveClassId}
                  onChange={(e) => {
                    setSelectedClassId(e.target.value);
                    setSelectedSubjectId('');
                    setDrafts({});
                    setSaveSuccess('');
                  }}
                >
                  {uniqueClasses.length === 0 ? <option value="">No assigned classes</option> : null}
                  {uniqueClasses.map((c) => (
                    <option key={c.classId} value={c.classId}>
                      {c.className}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dr-subject">Subject</Label>
                <Select
                  id="dr-subject"
                  value={selectedSubjectIdState || effectiveSubjectId || '__GENERAL__'}
                  onChange={(e) => setSelectedSubjectId(e.target.value)}
                >
                  <option value="__GENERAL__">General (All Subjects)</option>
                  {subjectsForClass.map((s) => (
                    <option key={s.subjectId} value={s.subjectId}>
                      {s.subjectName}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dr-date">Date</Label>
                <Input
                  id="dr-date"
                  type="date"
                  value={evaluationDate}
                  onChange={(e) => setEvaluationDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dr-cat">Category</Label>
                <Select id="dr-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dr-max">Max Marks (Optional)</Label>
                <Input
                  id="dr-max"
                  type="number"
                  min="1"
                  step="0.5"
                  placeholder="Optional"
                  value={defaultMaxMarks}
                  onChange={(e) => setDefaultMaxMarks(e.target.value)}
                />
              </div>
            </div>

            {saveError ? <ErrorBanner title="Could not save remarks" message={saveError} /> : null}
            {saveSuccess ? (
              <div className="rounded-lg border border-fk-green/30 bg-fk-green/10 px-3.5 py-2.5 text-sm text-fk-green">
                {saveSuccess}
              </div>
            ) : null}
            {rosterError ? <ErrorBanner title="Could not load class students" message={rosterError} /> : null}

            {rosterLoading ? (
              <LoadingSkeleton rows={4} />
            ) : !effectiveClassId ? (
              <EmptyState
                variant="plain"
                title="No assigned class selected"
                description="Ask administration to assign you to a class before recording daily remarks."
              />
            ) : roster.length === 0 ? (
              <EmptyState
                variant="plain"
                title="No active students in this class"
                description="Students enrolled in the selected class will appear here."
              />
            ) : (
              <form onSubmit={handleSaveDailyRemarks} className="space-y-3">
                <div className="w-full overflow-x-auto rounded-lg border border-fk-border">
                  <table className="w-full min-w-full border-collapse text-left text-sm">
                    <thead className="border-b border-fk-border bg-fk-surface text-xs font-semibold text-fk-muted">
                      <tr>
                        <th className="px-3 py-2.5">Roll</th>
                        <th className="px-3 py-2.5">Student</th>
                        <th className="px-3 py-2.5">Daily Remark</th>
                        {defaultMaxMarks ? <th className="px-3 py-2.5 w-28">Marks</th> : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-fk-border">
                      {roster.map((stu) => {
                        const d = drafts[stu.enrollmentId] || {};
                        return (
                          <tr key={stu.enrollmentId}>
                            <td className="px-3 py-2 font-mono text-xs text-fk-muted">
                              {stu.rollNumber || '—'}
                            </td>
                            <td className="px-3 py-2 font-medium text-fk-ink">
                              {stu.fullName}
                            </td>
                            <td className="px-3 py-2">
                              <Input
                                value={d.remarks ?? ''}
                                onChange={(e) => updateDraft(stu.enrollmentId, { remarks: e.target.value })}
                                placeholder="e.g., Attentive in class, completed homework neatly"
                                className="h-9"
                              />
                            </td>
                            {defaultMaxMarks ? (
                              <td className="px-3 py-2">
                                <Input
                                  type="number"
                                  min="0"
                                  step="0.5"
                                  max={defaultMaxMarks}
                                  value={d.marksObtained ?? ''}
                                  onChange={(e) => updateDraft(stu.enrollmentId, { marksObtained: e.target.value })}
                                  placeholder="—"
                                  className="h-9"
                                />
                              </td>
                            ) : null}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-xs text-fk-muted">
                    {readyRemarksCount} student(s) have remarks ready to save.
                  </span>
                  <Button type="submit" disabled={saving || readyRemarksCount === 0}>
                    {saving ? 'Saving Remarks…' : `Save Daily Remarks (${readyRemarksCount})`}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Recorded Daily Marks &amp; Remarks</CardTitle>
          </CardHeader>
          <ListControls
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
              <div className="p-4"><ErrorBanner title="Could not load performance records" message={list.errorMsg} onRetry={list.reload} /></div>
            ) : records.length === 0 ? (
              <div className="p-4"><EmptyState variant="plain" title="No remarks recorded yet" description="Daily remarks you save above will appear here." /></div>
            ) : (
              <Table variant="plain">
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Subject</TableHead>
                    {hasClassTeacherRole ? <TableHead>Recorded By</TableHead> : null}
                    <TableHead className="text-right tabular-nums">Marks</TableHead>
                    <TableHead>Remarks</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {records.map((rec) => (
                    <TableRow key={rec.id}>
                      <TableCell className="font-mono text-xs text-fk-muted">{rec.evaluationDate || '—'}</TableCell>
                      <TableCell className="font-medium text-fk-ink">
                        {rec.studentName || rec.enrollmentId}
                        {rec.rollNumber ? (
                          <span className="ml-1.5 font-mono text-xs text-fk-muted">(Roll {rec.rollNumber})</span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge variant="default">{rec.category}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-fk-muted">{rec.subjectName || 'General'}</TableCell>
                      {hasClassTeacherRole ? (
                        <TableCell className="text-xs text-fk-muted">{rec.teacherName || '—'}</TableCell>
                      ) : null}
                      <TableCell className="text-right tabular-nums">
                        {rec.marksObtained === null || rec.marksObtained === undefined ? '—' : `${rec.marksObtained} / ${rec.maxMarks ?? '—'}`}
                      </TableCell>
                      <TableCell>{rec.remarks || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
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
        </Card>
      </div>
    </PortalShell>
  );
}
