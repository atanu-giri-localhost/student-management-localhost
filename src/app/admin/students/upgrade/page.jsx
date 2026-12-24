'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { CloseIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';
import { cn } from '@/lib/utils';

const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function formatClassLabel(cls) {
  if (!cls) return '—';
  return `${cls.name}${cls.section ? ` - ${cls.section}` : ''}`;
}

export default function AdminStudentUpgradePage() {
  const {
    sessionData,
    loading: sessionLoading,
    errorMsg: sessionError,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'admin' });

  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);
  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);

  const [sourceSessionIdState, setSourceSessionId] = useState('');
  const [sourceClassId, setSourceClassId] = useState('');
  const [targetSessionId, setTargetSessionId] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedExamId, setSelectedExamId] = useState('');

  const [exams, setExams] = useState([]);
  const [rows, setRows] = useState([]);
  const [rowsLoading, setRowsLoading] = useState(false);
  const [rowsError, setRowsError] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitResult, setSubmitResult] = useState(null);
  const [assigningRolls, setAssigningRolls] = useState(false);

  const sourceSessionId =
    sourceSessionIdState || sessions.data.find((s) => s.isActive)?.id || '';

  const sortedClasses = useMemo(
    () =>
      [...classes.data].sort(
        (a, b) => Number(a.gradeLevel || 0) - Number(b.gradeLevel || 0) || String(a.name).localeCompare(String(b.name))
      ),
    [classes.data]
  );

  const findNextUpperClassId = useCallback(
    (currentClassId) => {
      const current = sortedClasses.find((c) => c.id === currentClassId);
      if (!current) return currentClassId;
      const sameSectionNext = sortedClasses.find(
        (c) => Number(c.gradeLevel) === Number(current.gradeLevel) + 1 && (c.section || null) === (current.section || null)
      );
      if (sameSectionNext) return sameSectionNext.id;
      const anyNext = sortedClasses.find((c) => Number(c.gradeLevel) === Number(current.gradeLevel) + 1);
      return anyNext ? anyNext.id : currentClassId;
    },
    [sortedClasses]
  );

  // Load published exams for source session
  useEffect(() => {
    if (!isAuthorized || !sourceSessionId) return;
    let cancelled = false;
    apiFetch(`/api/v1/examinations?academicSessionId=${encodeURIComponent(sourceSessionId)}&pageSize=50`)
      .then((res) => {
        if (!cancelled) {
          setExams(Array.isArray(res?.data) ? res.data : []);
          setSelectedExamId('');
        }
      })
      .catch(() => {
        if (!cancelled) setExams([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthorized, sourceSessionId]);

  const fetchRosterData = useCallback(
    async (sessId, clsId) => {
      const [enrRes, stuRes] = await Promise.all([
        apiFetch(
          `/api/v1/enrollments?academicSessionId=${encodeURIComponent(sessId)}&classId=${encodeURIComponent(clsId)}&enrollmentStatus=ACTIVE&pageSize=100`
        ),
        apiFetch(
          `/api/v1/students?academicSessionId=${encodeURIComponent(sessId)}&classId=${encodeURIComponent(clsId)}&pageSize=100`
        ),
      ]);

      const enrollments = Array.isArray(enrRes?.data) ? enrRes.data : [];
      const studentsById = new Map(
        (Array.isArray(stuRes?.data) ? stuRes.data : []).map((s) => [s.id, s])
      );

      const upperClassId = findNextUpperClassId(clsId);
      return enrollments
        .map((e, idx) => {
          const stu = studentsById.get(e.studentId);
          return {
            enrollmentId: e.id,
            studentId: e.studentId,
            fullName: stu?.fullName || e.studentId,
            admissionNumber: stu?.admissionNumber || '—',
            currentRollNumber: e.rollNumber || '—',
            selected: true,
            outcome: 'PROMOTED',
            targetClassId: upperClassId,
            newRollNumber: e.rollNumber ? String(e.rollNumber) : String(idx + 1),
            examStatus: null,
          };
        })
        .sort((a, b) => {
          const na = Number(a.currentRollNumber);
          const nb = Number(b.currentRollNumber);
          if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
          return String(a.fullName).localeCompare(String(b.fullName));
        });
    },
    [findNextUpperClassId]
  );

  const loadRoster = useCallback(async () => {
    if (!sourceSessionId || !sourceClassId) {
      setRows([]);
      return;
    }
    setRowsLoading(true);
    setRowsError('');
    setSubmitResult(null);
    setSubmitError('');

    try {
      const mapped = await fetchRosterData(sourceSessionId, sourceClassId);
      setRows(mapped);
    } catch (err) {
      setRowsError(err?.message || 'Unable to load active students for this class.');
      setRows([]);
    } finally {
      setRowsLoading(false);
    }
  }, [sourceSessionId, sourceClassId, fetchRosterData]);

  useEffect(() => {
    if (!isAuthorized || !sourceSessionId || !sourceClassId) return;
    let cancelled = false;
    fetchRosterData(sourceSessionId, sourceClassId)
      .then((mapped) => {
        if (!cancelled) {
          setRowsError('');
          setRows(mapped);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRowsError(err?.message || 'Unable to load active students for this class.');
          setRows([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthorized, sourceSessionId, sourceClassId, fetchRosterData]);

  async function applyExamResults(examId) {
    setSelectedExamId(examId);
    if (!examId || !sourceClassId) return;
    try {
      const res = await apiFetch(
        `/api/v1/examinations/${encodeURIComponent(examId)}/results?classId=${encodeURIComponent(sourceClassId)}`
      );
      const resultRows = Array.isArray(res?.data?.results)
        ? res.data.results
        : Array.isArray(res?.data?.students)
          ? res.data.students
          : Array.isArray(res?.data)
            ? res.data
            : [];
      const passByStudent = new Map();
      for (const r of resultRows) {
        const sid = r.studentId || r.student?.id;
        if (!sid) continue;
        passByStudent.set(sid, Boolean(r.overallPassed));
      }
      const upperClassId = findNextUpperClassId(sourceClassId);
      setRows((prev) =>
        prev.map((row) => {
          if (!passByStudent.has(row.studentId)) return row;
          const passed = passByStudent.get(row.studentId);
          return {
            ...row,
            examStatus: passed ? 'PASS' : 'FAIL',
            outcome: passed ? 'PROMOTED' : 'REPEATED',
            targetClassId: passed ? upperClassId : sourceClassId,
          };
        })
      );
    } catch (err) {
      setRowsError(err?.message || 'Unable to load examination results for auto-suggestion.');
    }
  }

  function updateRow(enrollmentId, patch) {
    setRows((prev) => prev.map((r) => (r.enrollmentId === enrollmentId ? { ...r, ...patch } : r)));
  }

  function setOutcomeForRow(enrollmentId, outcome) {
    const upperClassId = findNextUpperClassId(sourceClassId);
    updateRow(enrollmentId, {
      outcome,
      targetClassId: outcome === 'REPEATED' ? sourceClassId : upperClassId,
    });
  }

  async function autoAssignSerialRolls() {
    if (!targetSessionId || rows.length === 0) return;
    setAssigningRolls(true);
    setSubmitError('');
    try {
      const selectedRows = rows.filter((r) => r.selected);
      const uniqueClasses = [...new Set(selectedRows.map((r) => r.targetClassId).filter(Boolean))];
      const nextCounter = new Map();

      await Promise.all(
        uniqueClasses.map(async (clsId) => {
          const res = await apiFetch(
            `/api/v1/enrollments/next-roll?academicSessionId=${encodeURIComponent(targetSessionId)}&classId=${encodeURIComponent(clsId)}`
          );
          nextCounter.set(clsId, Number(res?.data?.nextRollNumber || 1));
        })
      );

      setRows((prev) =>
        prev.map((r) => {
          if (!r.selected || !r.targetClassId) return r;
          const nextNum = nextCounter.get(r.targetClassId) || 1;
          nextCounter.set(r.targetClassId, nextNum + 1);
          return { ...r, newRollNumber: String(nextNum) };
        })
      );
    } catch (err) {
      setSubmitError(err?.message || 'Unable to compute next serial roll numbers.');
    } finally {
      setAssigningRolls(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitError('');
    setSubmitResult(null);

    if (!sourceSessionId || !targetSessionId) {
      setSubmitError('Please select both Source and Target academic sessions.');
      return;
    }
    if (sourceSessionId === targetSessionId) {
      setSubmitError('Target academic session must be different from Source academic session.');
      return;
    }

    const selected = rows.filter((r) => r.selected);
    if (selected.length === 0) {
      setSubmitError('Select at least one student to upgrade.');
      return;
    }

    const missingRoll = selected.find((r) => !String(r.newRollNumber || '').trim());
    if (missingRoll) {
      setSubmitError(`Please enter a new Roll Number for ${missingRoll.fullName}.`);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        sourceSessionId,
        targetSessionId,
        startDate,
        items: selected.map((r) => ({
          enrollmentId: r.enrollmentId,
          targetClassId: r.targetClassId,
          rollNumber: String(r.newRollNumber).trim(),
          outcome: r.outcome,
        })),
      };
      const res = await apiFetch('/api/v1/enrollments/bulk-promote', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSubmitResult(res?.data ?? null);
      await loadRoster();
    } catch (err) {
      setSubmitError(err?.message || 'Unable to upgrade selected students.');
    } finally {
      setSubmitting(false);
    }
  }

  const selectedCount = rows.filter((r) => r.selected).length;
  const passCount = rows.filter((r) => r.selected && r.outcome === 'PROMOTED').length;
  const failCount = rows.filter((r) => r.selected && r.outcome === 'REPEATED').length;

  if (sessionLoading) {
    return (
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={5} />
      </PageContainer>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </PageContainer>
    );
  }

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Session-End Student Upgradation"
      activePath="/admin/students"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      {!isAuthorized ? (
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
          targetPortalKey="admin"
          targetPortalLabel="Administrator"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Administrator privileges are required to upgrade students."
        />
      ) : (
        <div className="space-y-5 lg:space-y-6">
          <PageHeader
            title="Session-End Student Upgradation"
            description="Create the next academic session in Academics first if it does not appear below. Student login passwords remain unchanged."
            actions={
              <Link
                href="/admin/students"
                aria-label="Close and go back"
                className={buttonVariants({ variant: 'ghost', size: 'icon' })}
              >
                <CloseIcon className="h-4 w-4" />
              </Link>
            }
          />

          <Card>
            <CardHeader className="pb-3">
              <h2 className="font-serif text-lg font-semibold text-navy">
                1. Select Source &amp; Target Academic Session
              </h2>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
                <div className="space-y-1.5">
                  <Label htmlFor="up-src-session" required>Source Session</Label>
                  <Select
                    id="up-src-session"
                    value={sourceSessionId}
                    onChange={(e) => {
                      setSourceSessionId(e.target.value);
                      setRows([]);
                      setExams([]);
                      setSelectedExamId('');
                    }}
                  >
                    <option value="">Select source session…</option>
                    {sessions.data.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}{s.isActive ? ' (Active)' : ''}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="up-src-class" required>Source Class</Label>
                  <Select
                    id="up-src-class"
                    value={sourceClassId}
                    onChange={(e) => {
                      setSourceClassId(e.target.value);
                      if (!e.target.value) setRows([]);
                    }}
                  >
                    <option value="">Select class…</option>
                    {sortedClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {formatClassLabel(c)}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="up-tgt-session" required>Target Session</Label>
                  <Select
                    id="up-tgt-session"
                    value={targetSessionId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setTargetSessionId(nextId);
                      const target = sessions.data.find((s) => s.id === nextId);
                      if (target?.startDate) setStartDate(target.startDate);
                    }}
                  >
                    <option value="">Select target session…</option>
                    {sessions.data
                      .filter((s) => s.id !== sourceSessionId)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}{s.isActive ? ' (Active)' : ''}
                        </option>
                      ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="up-start-date" required>Effective Start Date</Label>
                  <Input id="up-start-date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="up-exam">Auto-Suggest From Exam (Optional)</Label>
                  <Select
                    id="up-exam"
                    value={selectedExamId}
                    onChange={(e) => applyExamResults(e.target.value)}
                    disabled={!sourceClassId || exams.length === 0}
                  >
                    <option value="">Manual Pass / Fail</option>
                    {exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          {submitResult ? (
            <ToastBanner
              variant="success"
              title={`Upgrade completed: ${submitResult.totalUpgraded} student(s) processed (${submitResult.promotedCount} promoted, ${submitResult.repeatedCount} repeated).`}
              message="Previous session records remain preserved, and student login passwords remain unchanged."
            />
          ) : null}

          {rowsError ? <ErrorBanner title="Failed to load class roster" message={rowsError} onRetry={loadRoster} /> : null}
          {submitError ? <ErrorBanner title="Upgrade failed" message={submitError} /> : null}

          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-serif text-lg font-semibold text-navy">
                    2. Review Class, Pass/Fail &amp; New Roll Numbers
                  </h2>
                  {rows.length > 0 ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-line bg-cream-2 px-2.5 py-0.5 text-xs font-medium text-navy tabular-nums">
                      <span>Selected {selectedCount}</span>
                      <span className="text-fk-muted">·</span>
                      <span className="text-fk-green">Pass {passCount}</span>
                      <span className="text-fk-muted">·</span>
                      <span className="text-fk-orange">Repeat {failCount}</span>
                    </span>
                  ) : null}
                </div>
                <CardDescription className="text-xs sm:text-sm">
                  Pass upgrades to the upper class; Fail keeps the student in the same class. Roll numbers can be edited or auto-assigned serially.
                </CardDescription>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="max-sm:min-h-[44px]"
                  disabled={!targetSessionId || selectedCount === 0 || assigningRolls}
                  onClick={autoAssignSerialRolls}
                >
                  {assigningRolls ? 'Assigning…' : 'Auto-Assign Serial Rolls'}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {rowsLoading ? (
                <div className="p-4">
                  <LoadingSkeleton rows={4} />
                </div>
              ) : !sourceSessionId || !sourceClassId ? (
                <div className="p-4">
                  <EmptyState
                    variant="plain"
                    title="Select a source session and class"
                    description="Choose the ending academic session and class above to load active students."
                  />
                </div>
              ) : rows.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    variant="plain"
                    title="No active enrollments found"
                    description="All students in this class may already have been upgraded for the selected session."
                  />
                </div>
              ) : (
                <form onSubmit={handleSubmit}>
                  <div className="hidden lg:block">
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10 px-3">
                            <input
                              type="checkbox"
                              aria-label="Select all students"
                              checked={rows.length > 0 && rows.every((r) => r.selected)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setRows((prev) => prev.map((r) => ({ ...r, selected: checked })));
                              }}
                              className="h-4 w-4 rounded border-fk-border accent-fk-blue"
                            />
                          </TableHead>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Student</TableHead>
                          <TableHead>Old Roll</TableHead>
                          <TableHead>Exam</TableHead>
                          <TableHead>Result / Outcome</TableHead>
                          <TableHead>Target Class</TableHead>
                          <TableHead>New Roll Number</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {rows.map((row, i) => (
                          <TableRow key={row.enrollmentId} className={row.selected ? '' : 'opacity-50'}>
                            <TableCell className="px-3">
                              <input
                                type="checkbox"
                                aria-label={`Select ${row.fullName}`}
                                checked={row.selected}
                                onChange={(e) => updateRow(row.enrollmentId, { selected: e.target.checked })}
                                className="h-4 w-4 rounded border-fk-border accent-fk-blue"
                              />
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                              {i + 1}
                            </TableCell>
                            <TableCell>
                              <div className="font-medium text-fk-ink">{row.fullName}</div>
                              <div className="font-mono text-xs text-fk-muted">{row.admissionNumber}</div>
                            </TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted tabular-nums">
                              {row.currentRollNumber}
                            </TableCell>
                            <TableCell>
                              {row.examStatus ? (
                                <Badge variant={row.examStatus === 'PASS' ? 'success' : 'danger'}>{row.examStatus}</Badge>
                              ) : (
                                <span className="text-xs text-fk-muted">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <Select
                                value={row.outcome}
                                onChange={(e) => setOutcomeForRow(row.enrollmentId, e.target.value)}
                                className="min-w-[160px] sm:h-8"
                                aria-label={`Outcome for ${row.fullName}`}
                              >
                                <option value="PROMOTED">PASS → Upgrade (PROMOTED)</option>
                                <option value="REPEATED">FAIL → Same Class (REPEATED)</option>
                              </Select>
                            </TableCell>
                            <TableCell>
                              <Select
                                value={row.targetClassId}
                                onChange={(e) => updateRow(row.enrollmentId, { targetClassId: e.target.value })}
                                className="min-w-[170px] sm:h-8"
                                aria-label={`Target class for ${row.fullName}`}
                              >
                                {sortedClasses.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {formatClassLabel(c)}
                                  </option>
                                ))}
                              </Select>
                            </TableCell>
                            <TableCell>
                              <Input
                                value={row.newRollNumber}
                                onChange={(e) => updateRow(row.enrollmentId, { newRollNumber: e.target.value })}
                                className="w-28 font-mono sm:h-8"
                                placeholder="Roll #"
                                aria-label={`New roll number for ${row.fullName}`}
                                required={row.selected}
                              />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  <div className="space-y-2.5 p-3.5 sm:p-4 lg:hidden">
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-cream-2 px-3.5 py-2 text-sm font-medium text-navy">
                      <input
                        type="checkbox"
                        checked={rows.length > 0 && rows.every((r) => r.selected)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setRows((prev) => prev.map((r) => ({ ...r, selected: checked })));
                        }}
                        className="h-4 w-4 rounded border-fk-border accent-fk-blue"
                      />
                      <span>Select all ({selectedCount}/{rows.length})</span>
                    </label>
                    {rows.map((row, i) => (
                      <div
                        key={row.enrollmentId}
                        className={cn(
                          'space-y-3 rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2',
                          row.selected ? '' : 'opacity-60'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <label className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                            <input
                              type="checkbox"
                              aria-label={`Select ${row.fullName}`}
                              checked={row.selected}
                              onChange={(e) => updateRow(row.enrollmentId, { selected: e.target.checked })}
                              className="h-4 w-4 shrink-0 rounded border-fk-border accent-fk-blue"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-fk-ink">
                                {i + 1}. {row.fullName}
                              </p>
                              <p className="font-mono text-xs text-fk-muted">
                                {row.admissionNumber} · Old Roll: {row.currentRollNumber}
                              </p>
                            </div>
                          </label>
                          {row.examStatus ? (
                            <Badge variant={row.examStatus === 'PASS' ? 'success' : 'danger'} className="shrink-0">
                              {row.examStatus}
                            </Badge>
                          ) : null}
                        </div>

                        <div className="grid grid-cols-1 gap-2.5">
                          <div className="space-y-1">
                            <Label htmlFor={`up-m-out-${row.enrollmentId}`}>Result / Outcome</Label>
                            <Select
                              id={`up-m-out-${row.enrollmentId}`}
                              value={row.outcome}
                              onChange={(e) => setOutcomeForRow(row.enrollmentId, e.target.value)}
                            >
                              <option value="PROMOTED">PASS → Upgrade (PROMOTED)</option>
                              <option value="REPEATED">FAIL → Same Class (REPEATED)</option>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`up-m-cls-${row.enrollmentId}`}>Target Class</Label>
                            <Select
                              id={`up-m-cls-${row.enrollmentId}`}
                              value={row.targetClassId}
                              onChange={(e) => updateRow(row.enrollmentId, { targetClassId: e.target.value })}
                            >
                              {sortedClasses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {formatClassLabel(c)}
                                </option>
                              ))}
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`up-m-roll-${row.enrollmentId}`}>New Roll Number</Label>
                            <Input
                              id={`up-m-roll-${row.enrollmentId}`}
                              value={row.newRollNumber}
                              onChange={(e) => updateRow(row.enrollmentId, { newRollNumber: e.target.value })}
                              className="font-mono"
                              placeholder="Roll #"
                              required={row.selected}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="px-4 py-3 sm:px-5 sm:py-4">
                    <div className={FORM_FOOTER}>
                      <Link
                        href="/admin/students"
                        className={buttonVariants({ variant: 'outline', className: 'max-sm:min-h-[44px]' })}
                      >
                        Cancel
                      </Link>
                      <Button
                        type="submit"
                        className="max-sm:min-h-[44px]"
                        disabled={submitting || !targetSessionId || selectedCount === 0}
                      >
                        {submitting ? 'Upgrading Students…' : `Upgrade ${selectedCount} Student(s)`}
                      </Button>
                    </div>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </PortalShell>
  );
}
