'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { ExamFormDialog, EXAM_TYPES } from '@/components/performance/exam-form-dialog';
import { ExamSubjectDialog } from '@/components/performance/exam-subject-dialog';
import { MarksEntryPanel } from '@/components/performance/marks-entry-panel';
import { ReportCardView } from '@/components/performance/report-card-view';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

const TABS = [
  { id: 'exams', label: 'Exams' },
  { id: 'papers', label: 'Subjects / Papers' },
  { id: 'marks', label: 'Marks Entry' },
  { id: 'results', label: 'Results' },
];

function formatLabel(value) {
  if (!value) return '—';
  return String(value)
    .toLowerCase()
    .split('_')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

function buildClassLabel(item) {
  if (!item) return '—';
  const name = item.className || item.name || item.classId || item.id;
  const section = item.classSection ?? item.section;
  return `${name}${section ? ` - ${section}` : ''}`;
}

export default function TeacherExaminationsPage() {
  const {
    sessionData,
    loading: sessionLoading,
    errorMsg: sessionError,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'teacher' });
  const isAuthorized = hasAnyRole(sessionData, ['TEACHER']);
  const { toast, showToast, clearToast } = useToastState();

  const [assignments, setAssignments] = useState([]);
  const [assignmentsLoading, setAssignmentsLoading] = useState(false);
  const [assignmentsError, setAssignmentsError] = useState('');

  useEffect(() => {
    if (!sessionData || !isAuthorized) return undefined;
    const controller = new AbortController();
    let active = true;

    async function loadAssignments() {
      setAssignmentsLoading(true);
      setAssignmentsError('');
      try {
        const res = await apiFetch('/api/v1/teachers/me/assignments', {
          signal: controller.signal,
        });
        if (active && !controller.signal.aborted) {
          setAssignments(Array.isArray(res?.data) ? res.data : []);
        }
      } catch (err) {
        if (active && !controller.signal.aborted && err?.name !== 'AbortError') {
          setAssignmentsError(err?.message || 'Unable to load your class assignments.');
          setAssignments([]);
        }
      } finally {
        if (active && !controller.signal.aborted) {
          setAssignmentsLoading(false);
        }
      }
    }

    loadAssignments();
    return () => {
      active = false;
      controller.abort();
    };
  }, [sessionData, isAuthorized]);

  const { classTeacherClasses, regularOnlyClasses, allAssignedClasses, classTeacherClassIdSet } =
    useMemo(() => {
      const ctMap = new Map();
      const allMap = new Map();
      for (const a of assignments) {
        if (!a?.classId) continue;
        const entry = {
          id: a.classId,
          name: a.className || a.classId,
          section: a.classSection ?? null,
          label: buildClassLabel(a),
          academicSessionId: a.academicSessionId || '',
        };
        if (!allMap.has(a.classId)) {
          allMap.set(a.classId, entry);
        }
        if (a.responsibilityCategory === 'CLASS_TEACHER' && !ctMap.has(a.classId)) {
          ctMap.set(a.classId, entry);
        }
      }
      const sortByLabel = (a, b) => a.label.localeCompare(b.label);
      const ctClasses = [...ctMap.values()].sort(sortByLabel);
      const allClasses = [...allMap.values()].sort(sortByLabel);
      const regOnly = allClasses.filter((c) => !ctMap.has(c.id));
      return {
        classTeacherClasses: ctClasses,
        regularOnlyClasses: regOnly,
        allAssignedClasses: allClasses,
        classTeacherClassIdSet: new Set(ctClasses.map((c) => c.id)),
      };
    }, [assignments]);

  const isClassTeacher = classTeacherClasses.length > 0;
  const hasAnyAssignment = allAssignedClasses.length > 0;

  const sessions = useApiList(
    isAuthorized && isClassTeacher ? '/api/v1/academic-sessions?pageSize=100' : null
  );
  const subjects = useApiList(
    isAuthorized && hasAnyAssignment ? '/api/v1/subjects?pageSize=100' : null
  );

  const sessionMap = useMemo(
    () => new Map(sessions.data.map((s) => [s.id, s.name])),
    [sessions.data]
  );
  const activeSessionId = useMemo(() => {
    const fromAssignment = assignments.find((a) => a.academicSessionId)?.academicSessionId;
    if (fromAssignment) return fromAssignment;
    return sessions.data.find((s) => s.isActive)?.id || '';
  }, [assignments, sessions.data]);

  const activeSessionOptions = useMemo(() => {
    if (!activeSessionId) return [];
    const matched = sessions.data.find((s) => s.id === activeSessionId);
    if (matched) return [matched];
    return [{ id: activeSessionId, name: 'Active Session', isActive: true }];
  }, [activeSessionId, sessions.data]);

  const classLabelById = useMemo(() => {
    const map = new Map();
    for (const c of allAssignedClasses) map.set(c.id, c.label);
    return map;
  }, [allAssignedClasses]);

  const subjectMap = useMemo(
    () => Object.fromEntries(subjects.data.map((s) => [s.id, { name: s.name, code: s.code }])),
    [subjects.data]
  );

  const classLabel = useCallback((id) => classLabelById.get(id) || id || '—', [classLabelById]);
  const subjectLabel = useCallback(
    (id) => {
      const s = subjects.data.find((x) => x.id === id);
      return s ? `${s.code} — ${s.name}` : id || '—';
    },
    [subjects.data]
  );

  const [activeTab, setActiveTab] = useState('exams');
  const [examFilters, setExamFilters] = useState({ classId: '', examType: '', isPublished: '' });
  const examsList = usePaginatedList(
    isAuthorized && hasAnyAssignment ? '/api/v1/examinations' : null,
    {
      pageSize: 25,
      filters: isClassTeacher ? examFilters : {},
    }
  );
  const allExamsLookup = useApiList(
    isAuthorized && isClassTeacher ? '/api/v1/examinations?pageSize=100' : null
  );

  // Exams eligible for CLASS_TEACHER management (own class exams + shared session-wide exams)
  const manageableExams = useMemo(
    () =>
      allExamsLookup.data.filter(
        (exam) => exam.classId === null || classTeacherClassIdSet.has(exam.classId)
      ),
    [allExamsLookup.data, classTeacherClassIdSet]
  );

  const [examDialog, setExamDialog] = useState(null); // { mode, item? }
  const [togglingPublishId, setTogglingPublishId] = useState('');

  // Shared class focus selector for Class Exam Control
  const [focusedClassId, setFocusedClassId] = useState('');
  const effectiveFocusedClassId =
    focusedClassId && classTeacherClassIdSet.has(focusedClassId)
      ? focusedClassId
      : classTeacherClasses[0]?.id || '';

  // Tab 2: Subjects / Papers
  const [selectedPaperExamId, setSelectedPaperExamId] = useState('');
  const effectivePaperExamId =
    selectedPaperExamId && manageableExams.some((e) => e.id === selectedPaperExamId)
      ? selectedPaperExamId
      : manageableExams[0]?.id || '';
  const selectedPaperExam =
    manageableExams.find((e) => e.id === effectivePaperExamId) || null;
  const paperClassFilter =
    selectedPaperExam?.classId && classTeacherClassIdSet.has(selectedPaperExam.classId)
      ? selectedPaperExam.classId
      : effectiveFocusedClassId;

  const examSubjectsUrl =
    isAuthorized && isClassTeacher && effectivePaperExamId && paperClassFilter
      ? `/api/v1/examinations/${effectivePaperExamId}/subjects?classId=${encodeURIComponent(paperClassFilter)}&pageSize=100`
      : null;
  const examSubjects = useApiList(examSubjectsUrl);
  const [examSubjectDialog, setExamSubjectDialog] = useState(null); // { mode, item? }

  const canModifyPapersForSelectedExam = Boolean(
    selectedPaperExam &&
      (selectedPaperExam.classId !== null || !selectedPaperExam.isPublished)
  );

  // Tab 3: Marks Entry
  const [marksExamId, setMarksExamId] = useState('');
  const effectiveMarksExamId =
    marksExamId && manageableExams.some((e) => e.id === marksExamId)
      ? marksExamId
      : effectivePaperExamId;
  const selectedMarksExam =
    manageableExams.find((e) => e.id === effectiveMarksExamId) || null;
  const marksClassId =
    selectedMarksExam?.classId && classTeacherClassIdSet.has(selectedMarksExam.classId)
      ? selectedMarksExam.classId
      : effectiveFocusedClassId;

  const marksSubjectsUrl =
    isAuthorized && isClassTeacher && effectiveMarksExamId && marksClassId
      ? `/api/v1/examinations/${effectiveMarksExamId}/subjects?classId=${encodeURIComponent(marksClassId)}&pageSize=100`
      : null;
  const marksSubjects = useApiList(marksSubjectsUrl);
  const [selectedMarksSubjectId, setSelectedMarksSubjectId] = useState('');
  const selectedMarksSubject = useMemo(
    () =>
      marksSubjects.data.find((es) => es.id === selectedMarksSubjectId) ||
      marksSubjects.data[0] ||
      null,
    [marksSubjects.data, selectedMarksSubjectId]
  );

  // Tab 4: Results
  const [resultsExamId, setResultsExamId] = useState('');
  const [resultsPage, setResultsPage] = useState(1);
  const effectiveResultsExamId =
    resultsExamId && manageableExams.some((e) => e.id === resultsExamId)
      ? resultsExamId
      : manageableExams[0]?.id || '';
  const selectedResultsExam =
    manageableExams.find((e) => e.id === effectiveResultsExamId) || null;
  const effectiveResultsClassId =
    selectedResultsExam?.classId && classTeacherClassIdSet.has(selectedResultsExam.classId)
      ? selectedResultsExam.classId
      : effectiveFocusedClassId;

  const [classResultsData, setClassResultsData] = useState(null);
  const [classResultsLoading, setClassResultsLoading] = useState(false);
  const [classResultsError, setClassResultsError] = useState('');
  const [reportCardTarget, setReportCardTarget] = useState(null);

  const loadClassResults = useCallback(async () => {
    if (
      !isAuthorized ||
      !isClassTeacher ||
      !effectiveResultsExamId ||
      !effectiveResultsClassId
    ) {
      setClassResultsData(null);
      return;
    }
    setClassResultsLoading(true);
    setClassResultsError('');
    try {
      const res = await apiFetch(
        `/api/v1/examinations/${effectiveResultsExamId}/results?classId=${encodeURIComponent(effectiveResultsClassId)}&page=${resultsPage}&pageSize=25`
      );
      setClassResultsData(res?.data ?? null);
    } catch (err) {
      setClassResultsError(err?.message || 'Unable to load class results.');
      setClassResultsData(null);
    } finally {
      setClassResultsLoading(false);
    }
  }, [isAuthorized, isClassTeacher, effectiveResultsExamId, effectiveResultsClassId, resultsPage]);

  useEffect(() => {
    if (activeTab !== 'results' || !isClassTeacher) return undefined;
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      await loadClassResults();
    });
    return () => {
      active = false;
    };
  }, [activeTab, isClassTeacher, loadClassResults]);

  // Read-only papers preview dialog for REGULAR_TEACHER schedule view
  const [scheduleDialogExam, setScheduleDialogExam] = useState(null);
  const scheduleDialogSubjects = useApiList(
    isAuthorized && !isClassTeacher && scheduleDialogExam
      ? `/api/v1/examinations/${scheduleDialogExam.id}/subjects?pageSize=100`
      : null
  );

  async function handleTogglePublish(exam) {
    if (!exam?.id || !exam.classId || !classTeacherClassIdSet.has(exam.classId)) return;
    setTogglingPublishId(exam.id);
    try {
      const res = await apiFetch(`/api/v1/examinations/${exam.id}`, {
        method: 'PATCH',
        body: { isPublished: !exam.isPublished },
      });
      const updated = res?.data;
      examsList.reload();
      allExamsLookup.reload();
      showToast({
        variant: 'success',
        title: updated?.isPublished ? 'Examination published' : 'Examination reverted to draft',
        message: exam.name,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Failed to update publish state',
        message: err?.message || 'Unable to update examination.',
      });
    } finally {
      setTogglingPublishId('');
    }
  }

  function refreshExams() {
    examsList.reload();
    allExamsLookup.reload();
  }

  if (sessionLoading) {
    return (
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={4} />
      </PageContainer>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner
          title="Session check failed"
          message={sessionError || 'Please sign in again.'}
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
        pageTitle="Examinations"
        activePath="/teacher/examinations"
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

  const activeExamFilterCount = [
    examFilters.classId,
    examFilters.examType,
    examFilters.isPublished,
  ].filter(Boolean).length;

  return (
    <PortalShell
      roleName="TEACHER"
      roleLabel="Teacher"
      pageTitle="Examinations"
      activePath="/teacher/examinations"
      userLabel={getSessionDisplayName(sessionData)}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        {toast ? (
          <ToastBanner
            variant={toast.variant}
            title={toast.title}
            message={toast.message}
            onDismiss={clearToast}
          />
        ) : null}

        {assignmentsError ? (
          <ErrorBanner title="Could not load assignments" message={assignmentsError} />
        ) : null}

        {assignmentsLoading ? (
          <Card>
            <CardContent className="p-4">
              <LoadingSkeleton rows={4} />
            </CardContent>
          </Card>
        ) : !hasAnyAssignment ? (
          <Card>
            <CardContent className="p-6">
              <EmptyState
                variant="plain"
                title="No active class assignments"
                description="Ask administration to assign you to a class for the active academic session to view or manage examinations."
              />
            </CardContent>
          </Card>
        ) : !isClassTeacher ? (
          /* REGULAR_TEACHER ONLY: Role-separation banner + read-only published schedule */
          <div className="space-y-3.5 sm:space-y-6">
            <Card className="border-fk-border bg-fk-canvas/60">
              <CardHeader className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="default">Regular Teacher</Badge>
                    <CardTitle className="text-base">
                      Exam Control Is Managed by Class Teachers
                    </CardTitle>
                  </div>
                  <CardDescription className="text-xs sm:text-sm">
                    Exam creation, subject paper setup, exam marks entry, and result publishing are restricted to each class&apos;s assigned Class Teacher (and administrators). As a Regular Teacher, you record daily marks and remarks for your assigned classes.
                  </CardDescription>
                </div>
                <Link
                  href="/teacher/performance"
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-fk-blue px-4 text-sm font-medium text-white transition-colors hover:bg-fk-blue-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60"
                >
                  Give Daily Marks
                </Link>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Published Examination Schedules</CardTitle>
                <CardDescription className="text-xs sm:text-sm">
                  Read-only schedule of published examinations for your assigned classes:{' '}
                  {regularOnlyClasses.map((c) => c.label).join(', ')}.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {examsList.loading ? (
                  <div className="p-4">
                    <LoadingSkeleton rows={4} />
                  </div>
                ) : examsList.errorMsg ? (
                  <div className="p-4">
                    <ErrorBanner
                      title="Could not load examinations"
                      message={examsList.errorMsg}
                      onRetry={examsList.reload}
                    />
                  </div>
                ) : examsList.data.length === 0 ? (
                  <div className="p-4">
                    <EmptyState
                      variant="plain"
                      title="No published examinations"
                      description="Published examination schedules for your assigned classes will appear here."
                    />
                  </div>
                ) : (
                  <Table variant="plain">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Exam</TableHead>
                        <TableHead>Scope</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Window</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Schedule</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {examsList.data.map((exam) => (
                        <TableRow key={exam.id}>
                          <TableCell className="font-medium text-fk-ink">{exam.name}</TableCell>
                          <TableCell>
                            {exam.classId ? (
                              <Badge variant="default">{classLabel(exam.classId)}</Badge>
                            ) : (
                              <span className="text-xs text-fk-muted">Session-wide</span>
                            )}
                          </TableCell>
                          <TableCell>{formatLabel(exam.examType)}</TableCell>
                          <TableCell className="font-mono text-xs text-fk-muted">
                            {exam.startDate || '—'} → {exam.endDate || '—'}
                          </TableCell>
                          <TableCell>
                            <Badge variant="success">PUBLISHED</Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setScheduleDialogExam(exam)}
                            >
                              View Papers
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
              <div className="border-t border-fk-border px-4 py-3 sm:px-5">
                <ListPagination
                  page={examsList.page}
                  totalPages={examsList.totalPages}
                  total={examsList.total}
                  pageSize={examsList.pageSize}
                  onPageChange={examsList.setPage}
                  loading={examsList.loading}
                />
              </div>
            </Card>
          </div>
        ) : (
          /* CLASS_TEACHER: Full Class Exam Control workspace */
          <div className="space-y-3.5 sm:space-y-6">
            <Card className="print:hidden">
              <CardHeader className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="primary">Class Teacher</Badge>
                    <CardTitle className="text-base">Class Exam Control</CardTitle>
                  </div>
                  <CardDescription className="text-xs sm:text-sm">
                    Create class exams, schedule subject papers, enter all subjects&apos; marks, publish results, and print report cards for:{' '}
                    <span className="font-medium text-fk-ink">
                      {classTeacherClasses.map((c) => c.label).join(', ')}
                    </span>
                    .
                  </CardDescription>
                </div>
                <div className="w-full shrink-0 sm:w-56">
                  <Label htmlFor="ct-class-select" className="mb-1 block text-xs text-fk-muted">
                    Managed Class
                  </Label>
                  <Select
                    id="ct-class-select"
                    value={effectiveFocusedClassId}
                    onChange={(e) => {
                      setFocusedClassId(e.target.value);
                      setSelectedMarksSubjectId('');
                      setResultsPage(1);
                      setReportCardTarget(null);
                    }}
                  >
                    {classTeacherClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </CardHeader>

              {regularOnlyClasses.length > 0 ? (
                <div className="mx-4 mb-3.5 rounded-lg border border-fk-border bg-fk-canvas/70 px-3.5 py-2.5 text-xs text-fk-muted sm:mx-5">
                  <span className="font-medium text-fk-ink">Dual assignment note:</span>{' '}
                  You have <strong className="text-fk-ink">Class Exam Control</strong> for{' '}
                  {classTeacherClasses.map((c) => c.label).join(', ')}. Your other class(es) (
                  {regularOnlyClasses.map((c) => c.label).join(', ')}) are{' '}
                  <strong className="text-fk-ink">Regular Teacher</strong> assignments with{' '}
                  <Link
                    href="/teacher/performance"
                    className="font-medium text-fk-blue hover:underline"
                  >
                    Daily Marks only
                  </Link>
                  .
                </div>
              ) : null}
            </Card>

            <div
              className="flex flex-wrap gap-2 border-b border-fk-border pb-2 print:hidden"
              role="tablist"
              aria-label="Class Exam Control tabs"
            >
              {TABS.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={
                      active
                        ? 'rounded-lg bg-fk-blue px-3.5 py-2 text-xs font-semibold text-white'
                        : 'rounded-lg px-3.5 py-2 text-xs font-medium text-fk-muted transition hover:bg-fk-canvas'
                    }
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* TAB 1: EXAMS */}
            {activeTab === 'exams' ? (
              <Card>
                <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                  <div className="min-w-0">
                    <CardTitle>Examinations</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">
                      Manage exams owned by your class(es). Session-wide exams are shared — manage your own class&apos;s papers and marks only.
                    </CardDescription>
                  </div>
                  <Button
                    size="sm"
                    className="shrink-0"
                    disabled={!activeSessionId || classTeacherClasses.length === 0}
                    onClick={() => setExamDialog({ mode: 'create' })}
                  >
                    + Create Examination
                  </Button>
                </CardHeader>
                <ListControls
                  filters={
                    <>
                      <Select
                        value={examFilters.classId}
                        onChange={(e) =>
                          setExamFilters((f) => ({ ...f, classId: e.target.value }))
                        }
                        className="h-9 w-full sm:w-48"
                        aria-label="Filter by class scope"
                      >
                        <option value="">All my classes &amp; shared</option>
                        {classTeacherClasses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label} (Owned)
                          </option>
                        ))}
                      </Select>
                      <Select
                        value={examFilters.examType}
                        onChange={(e) =>
                          setExamFilters((f) => ({ ...f, examType: e.target.value }))
                        }
                        className="h-9 w-full sm:w-40"
                        aria-label="Filter by exam type"
                      >
                        <option value="">All types</option>
                        {EXAM_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {formatLabel(t)}
                          </option>
                        ))}
                      </Select>
                      <Select
                        value={examFilters.isPublished}
                        onChange={(e) =>
                          setExamFilters((f) => ({ ...f, isPublished: e.target.value }))
                        }
                        className="h-9 w-full sm:w-36"
                        aria-label="Filter by publish state"
                      >
                        <option value="">All statuses</option>
                        <option value="true">Published</option>
                        <option value="false">Draft</option>
                      </Select>
                    </>
                  }
                  activeFilterCount={activeExamFilterCount}
                  onClearFilters={() =>
                    setExamFilters({ classId: '', examType: '', isPublished: '' })
                  }
                  showPagination={false}
                />
                <CardContent className="p-0">
                  {examsList.loading ? (
                    <div className="p-4">
                      <LoadingSkeleton rows={4} />
                    </div>
                  ) : examsList.errorMsg ? (
                    <div className="p-4">
                      <ErrorBanner
                        title="Could not load examinations"
                        message={examsList.errorMsg}
                        onRetry={examsList.reload}
                      />
                    </div>
                  ) : examsList.data.length === 0 ? (
                    <div className="p-4">
                      <EmptyState
                        variant="plain"
                        title="No examinations yet"
                        description="Create a class examination to schedule papers and enter student marks."
                      />
                    </div>
                  ) : (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Exam</TableHead>
                          <TableHead>Scope</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Window</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {examsList.data.map((exam) => {
                          const isOwnClassExam =
                            exam.classId !== null && classTeacherClassIdSet.has(exam.classId);
                          const isSharedExam = exam.classId === null;
                          const canManagePapers = isOwnClassExam || isSharedExam;

                          return (
                            <TableRow key={exam.id}>
                              <TableCell className="font-medium text-fk-ink">{exam.name}</TableCell>
                              <TableCell>
                                {isOwnClassExam ? (
                                  <Badge variant="info">{classLabel(exam.classId)}</Badge>
                                ) : isSharedExam ? (
                                  <span className="text-xs text-fk-muted">
                                    Shared (Manage own class papers &amp; marks)
                                  </span>
                                ) : (
                                  <Badge variant="default">
                                    {classLabel(exam.classId)} · Read-only
                                  </Badge>
                                )}
                              </TableCell>
                              <TableCell>{formatLabel(exam.examType)}</TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted">
                                {exam.startDate || '—'} → {exam.endDate || '—'}
                              </TableCell>
                              <TableCell>
                                <Badge variant={exam.isPublished ? 'success' : 'warning'}>
                                  {exam.isPublished ? 'PUBLISHED' : 'DRAFT'}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  {canManagePapers ? (
                                    <>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => {
                                          if (isOwnClassExam) setFocusedClassId(exam.classId);
                                          setSelectedPaperExamId(exam.id);
                                          setMarksExamId(exam.id);
                                          setSelectedMarksSubjectId('');
                                          setActiveTab('papers');
                                        }}
                                      >
                                        Papers
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => {
                                          if (isOwnClassExam) setFocusedClassId(exam.classId);
                                          setResultsExamId(exam.id);
                                          setResultsPage(1);
                                          setReportCardTarget(null);
                                          setActiveTab('results');
                                        }}
                                      >
                                        Results
                                      </Button>
                                    </>
                                  ) : (
                                    <span className="text-xs text-fk-muted">Daily Marks only</span>
                                  )}
                                  {isOwnClassExam ? (
                                    <>
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={togglingPublishId === exam.id}
                                        onClick={() => handleTogglePublish(exam)}
                                      >
                                        {togglingPublishId === exam.id
                                          ? 'Updating…'
                                          : exam.isPublished
                                            ? 'Unpublish'
                                            : 'Publish'}
                                      </Button>
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => setExamDialog({ mode: 'edit', item: exam })}
                                      >
                                        Edit
                                      </Button>
                                    </>
                                  ) : null}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
                <div className="border-t border-fk-border px-4 py-3 sm:px-5">
                  <ListPagination
                    page={examsList.page}
                    totalPages={examsList.totalPages}
                    total={examsList.total}
                    pageSize={examsList.pageSize}
                    onPageChange={examsList.setPage}
                    loading={examsList.loading}
                  />
                </div>
              </Card>
            ) : null}

            {/* TAB 2: SUBJECTS / PAPERS */}
            {activeTab === 'papers' ? (
              <Card>
                <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                  <div className="min-w-0">
                    <CardTitle>Subjects / Papers</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">
                      Schedule subject papers, dates, and max/passing marks for{' '}
                      {classLabel(paperClassFilter)}.
                    </CardDescription>
                  </div>
                  <Button
                    size="sm"
                    className="shrink-0"
                    disabled={
                      !selectedPaperExam ||
                      !canModifyPapersForSelectedExam ||
                      subjects.data.length === 0
                    }
                    onClick={() => setExamSubjectDialog({ mode: 'create' })}
                  >
                    + Add Exam Subject
                  </Button>
                </CardHeader>
                <CardContent className="space-y-4 px-3.5 py-3 sm:px-5 sm:py-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="ct-paper-exam">Examination</Label>
                      <Select
                        id="ct-paper-exam"
                        value={effectivePaperExamId}
                        onChange={(e) => {
                          setSelectedPaperExamId(e.target.value);
                          setMarksExamId(e.target.value);
                          setSelectedMarksSubjectId('');
                        }}
                      >
                        {manageableExams.length === 0 ? (
                          <option value="">No examinations</option>
                        ) : null}
                        {manageableExams.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.name} ·{' '}
                            {e.classId ? classLabel(e.classId) : 'Shared (Session-wide)'} ·{' '}
                            {e.isPublished ? 'Published' : 'Draft'}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="flex items-end">
                      <div className="w-full rounded-lg border border-fk-border bg-fk-canvas/70 px-3 py-2 text-xs text-fk-muted">
                        <span className="font-medium text-fk-ink">Class slice:</span>{' '}
                        {classLabel(paperClassFilter)}
                        {selectedPaperExam?.classId === null && selectedPaperExam?.isPublished
                          ? ' · Published session-wide papers are locked to admins.'
                          : ''}
                      </div>
                    </div>
                  </div>

                  {!selectedPaperExam ? (
                    <EmptyState
                      variant="plain"
                      title="No examination selected"
                      description="Create an examination first to schedule subject papers."
                    />
                  ) : examSubjects.loading ? (
                    <LoadingSkeleton rows={3} />
                  ) : examSubjects.errorMsg ? (
                    <ErrorBanner
                      title="Could not load papers"
                      message={examSubjects.errorMsg}
                      onRetry={examSubjects.reload}
                    />
                  ) : examSubjects.data.length === 0 ? (
                    <EmptyState
                      variant="plain"
                      title="No papers scheduled"
                      description="Add subject papers for this class to begin entering marks."
                    />
                  ) : (
                    <Table variant="default">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Class</TableHead>
                          <TableHead>Subject</TableHead>
                          <TableHead>Exam Date</TableHead>
                          <TableHead className="lg:text-right">Pass / Max</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {examSubjects.data.map((es) => (
                          <TableRow key={es.id}>
                            <TableCell className="font-medium text-fk-ink">
                              {classLabel(es.classId)}
                            </TableCell>
                            <TableCell>{subjectLabel(es.subjectId)}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted">
                              {es.examDate}
                            </TableCell>
                            <TableCell className="font-mono text-xs lg:text-right tabular-nums">
                              {es.passingMarks} / {es.maxMarks}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="inline-flex items-center gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setMarksExamId(selectedPaperExam.id);
                                    setSelectedMarksSubjectId(es.id);
                                    setActiveTab('marks');
                                  }}
                                >
                                  Enter Marks
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={!canModifyPapersForSelectedExam}
                                  onClick={() => setExamSubjectDialog({ mode: 'edit', item: es })}
                                >
                                  Edit Paper
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            ) : null}

            {/* TAB 3: MARKS ENTRY */}
            {activeTab === 'marks' ? (
              <div className="space-y-3.5 sm:space-y-6">
                <Card>
                  <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                    <CardTitle>Select Examination &amp; Subject Paper</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">
                      As Class Teacher, you can enter and update marks for all subjects in{' '}
                      {classLabel(marksClassId)} while the exam is in Draft state.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-4 px-3.5 pb-4 sm:grid-cols-2 sm:px-5">
                    <div className="space-y-1.5">
                      <Label htmlFor="ct-marks-exam">Examination</Label>
                      <Select
                        id="ct-marks-exam"
                        value={effectiveMarksExamId}
                        onChange={(e) => {
                          setMarksExamId(e.target.value);
                          setSelectedMarksSubjectId('');
                        }}
                      >
                        {manageableExams.length === 0 ? (
                          <option value="">No examinations</option>
                        ) : null}
                        {manageableExams.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.name} ·{' '}
                            {e.classId ? classLabel(e.classId) : 'Shared (Session-wide)'} ·{' '}
                            {e.isPublished ? 'Published (Locked)' : 'Draft'}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ct-marks-paper">Subject Paper</Label>
                      <Select
                        id="ct-marks-paper"
                        value={selectedMarksSubject?.id || ''}
                        onChange={(e) => setSelectedMarksSubjectId(e.target.value)}
                        disabled={marksSubjects.data.length === 0}
                      >
                        {marksSubjects.data.length === 0 ? (
                          <option value="">No papers scheduled</option>
                        ) : null}
                        {marksSubjects.data.map((es) => (
                          <option key={es.id} value={es.id}>
                            {subjectLabel(es.subjectId)} ({es.passingMarks}/{es.maxMarks})
                          </option>
                        ))}
                      </Select>
                    </div>
                  </CardContent>
                </Card>

                {!selectedMarksExam ? (
                  <Card>
                    <CardContent className="p-4">
                      <EmptyState
                        variant="plain"
                        title="No examination available"
                        description="Create an examination and schedule papers to enter marks."
                      />
                    </CardContent>
                  </Card>
                ) : marksSubjects.loading ? (
                  <Card>
                    <CardContent className="p-4">
                      <LoadingSkeleton rows={4} />
                    </CardContent>
                  </Card>
                ) : marksSubjects.errorMsg ? (
                  <ErrorBanner
                    title="Could not load subject papers"
                    message={marksSubjects.errorMsg}
                    onRetry={marksSubjects.reload}
                  />
                ) : !selectedMarksSubject ? (
                  <Card>
                    <CardContent className="p-4">
                      <EmptyState
                        variant="plain"
                        title="No papers scheduled for this class"
                        description="Open the Subjects / Papers tab to add papers before entering marks."
                      />
                    </CardContent>
                  </Card>
                ) : (
                  <MarksEntryPanel
                    key={selectedMarksSubject.id}
                    exam={selectedMarksExam}
                    examSubject={selectedMarksSubject}
                    classLabel={classLabel(selectedMarksSubject.classId)}
                    subjectLabel={subjectLabel(selectedMarksSubject.subjectId)}
                    rosterMode="teacher"
                    readOnly={Boolean(selectedMarksExam.isPublished)}
                    readOnlyReason={
                      selectedMarksExam.classId === null
                        ? 'This shared session-wide examination is published. Marks are locked for teachers — contact administration to reopen.'
                        : 'This examination is published. Marks are locked for teachers — unpublish it from the Exams tab first to make changes.'
                    }
                    onSaved={() => {
                      showToast({
                        variant: 'success',
                        title: 'Marks saved',
                        message: `Updated marks for ${subjectLabel(selectedMarksSubject.subjectId)}.`,
                      });
                    }}
                    onError={(msg) => {
                      showToast({
                        variant: 'error',
                        title: 'Marks update failed',
                        message: msg,
                      });
                    }}
                  />
                )}
              </div>
            ) : null}

            {/* TAB 4: RESULTS */}
            {activeTab === 'results' ? (
              <div className="space-y-3.5 sm:space-y-6">
                <Card className="print:hidden">
                  <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                    <CardTitle>Class Results &amp; Report Cards</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">
                      Consolidated grades, percentages, and printable student report cards for your managed class.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 px-3.5 pb-4 sm:px-5">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="ct-res-exam">Examination</Label>
                        <Select
                          id="ct-res-exam"
                          value={effectiveResultsExamId}
                          onChange={(e) => {
                            setResultsExamId(e.target.value);
                            setResultsPage(1);
                            setReportCardTarget(null);
                          }}
                        >
                          {manageableExams.length === 0 ? (
                            <option value="">No examinations</option>
                          ) : null}
                          {manageableExams.map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.name} ·{' '}
                              {e.classId ? classLabel(e.classId) : 'Shared (Session-wide)'}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="flex items-end">
                        <div className="w-full rounded-lg border border-fk-border bg-fk-canvas/70 px-3 py-2 text-xs text-fk-muted">
                          <span className="font-medium text-fk-ink">Class:</span>{' '}
                          {classLabel(effectiveResultsClassId)}
                          {selectedResultsExam?.classId
                            ? ' (locked to exam owner class)'
                            : ''}
                        </div>
                      </div>
                    </div>

                    {classResultsLoading ? (
                      <LoadingSkeleton rows={4} />
                    ) : classResultsError ? (
                      <ErrorBanner
                        title="Could not load class results"
                        message={classResultsError}
                        onRetry={loadClassResults}
                      />
                    ) : !classResultsData ||
                      !Array.isArray(classResultsData.results) ||
                      classResultsData.results.length === 0 ? (
                      <EmptyState
                        variant="plain"
                        title="No class results"
                        description="Ensure active students are enrolled in this class and exam subjects have been configured."
                      />
                    ) : (
                      <>
                        <Table variant="default">
                          <TableHeader>
                            <TableRow>
                              <TableHead>Roll</TableHead>
                              <TableHead>Student</TableHead>
                              <TableHead className="lg:text-right">Marks</TableHead>
                              <TableHead className="lg:text-right">Percentage</TableHead>
                              <TableHead>Grade</TableHead>
                              <TableHead>Outcome</TableHead>
                              <TableHead className="text-right">Report Card</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {classResultsData.results.map((r) => {
                              const outcome = r.overallPassed
                                ? 'PASS'
                                : r.incomplete
                                  ? 'INCOMPLETE'
                                  : 'FAIL';
                              const outcomeVar = r.overallPassed
                                ? 'success'
                                : r.incomplete
                                  ? 'warning'
                                  : 'danger';
                              return (
                                <TableRow key={r.enrollmentId}>
                                  <TableCell className="font-mono text-xs text-fk-muted">
                                    {r.rollNumber || '—'}
                                  </TableCell>
                                  <TableCell>
                                    <div className="font-medium text-fk-ink">{r.fullName}</div>
                                    <div className="font-mono text-[11px] text-fk-muted">
                                      {r.admissionNumber}
                                    </div>
                                  </TableCell>
                                  <TableCell className="font-mono text-xs lg:text-right tabular-nums">
                                    {r.totalMarksObtained} / {r.gradedMaxMarks}
                                  </TableCell>
                                  <TableCell className="font-semibold text-fk-ink lg:text-right tabular-nums">
                                    {r.percentage !== null && r.percentage !== undefined
                                      ? `${r.percentage}%`
                                      : '—'}
                                  </TableCell>
                                  <TableCell>{r.grade?.gradeLabel || '—'}</TableCell>
                                  <TableCell>
                                    <Badge variant={outcomeVar}>{outcome}</Badge>
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() =>
                                        setReportCardTarget({
                                          ...r,
                                          examination: classResultsData.examination,
                                        })
                                      }
                                    >
                                      View / Print
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>

                        {classResultsData.pagination &&
                        classResultsData.pagination.totalPages > 1 ? (
                          <div className="flex items-center justify-end gap-2 pt-2">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={resultsPage <= 1}
                              onClick={() => setResultsPage((p) => Math.max(1, p - 1))}
                            >
                              Prev
                            </Button>
                            <span className="text-xs font-medium text-fk-muted">
                              {resultsPage} / {classResultsData.pagination.totalPages}
                            </span>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={resultsPage >= classResultsData.pagination.totalPages}
                              onClick={() => setResultsPage((p) => p + 1)}
                            >
                              Next
                            </Button>
                          </div>
                        ) : null}
                      </>
                    )}
                  </CardContent>
                </Card>

                {reportCardTarget ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between print:hidden">
                      <h3 className="text-sm font-semibold text-fk-ink">
                        Printable Report Card Preview
                      </h3>
                      <Button variant="ghost" size="sm" onClick={() => setReportCardTarget(null)}>
                        Close Preview
                      </Button>
                    </div>
                    <ReportCardView
                      result={reportCardTarget}
                      studentMeta={{
                        fullName: reportCardTarget.fullName,
                        admissionNumber: reportCardTarget.admissionNumber,
                        rollNumber: reportCardTarget.rollNumber,
                      }}
                      classLabel={classLabel(effectiveResultsClassId)}
                      sessionName={
                        sessionMap.get(reportCardTarget.examination?.academicSessionId) || ''
                      }
                      subjectMap={subjectMap}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        {examDialog ? (
          <ExamFormDialog
            key={examDialog.item?.id || 'new-ct-exam'}
            mode={examDialog.mode}
            item={examDialog.item}
            sessions={activeSessionOptions}
            defaultSessionId={activeSessionId}
            classOptions={classTeacherClasses}
            requireClass
            lockSession
            onClose={() => setExamDialog(null)}
            onSaved={(saved) => {
              refreshExams();
              showToast({
                variant: 'success',
                title:
                  examDialog.mode === 'create'
                    ? 'Class examination created'
                    : 'Examination updated',
                message: saved?.name,
              });
            }}
          />
        ) : null}

        {examSubjectDialog && selectedPaperExam ? (
          <ExamSubjectDialog
            key={examSubjectDialog.item?.id || 'new-ct-paper'}
            mode={examSubjectDialog.mode}
            item={examSubjectDialog.item}
            exam={selectedPaperExam}
            classOptions={classTeacherClasses}
            defaultClassId={paperClassFilter}
            subjects={subjects.data}
            onClose={() => setExamSubjectDialog(null)}
            onSaved={() => {
              examSubjects.reload();
              marksSubjects.reload();
              showToast({
                variant: 'success',
                title:
                  examSubjectDialog.mode === 'create'
                    ? 'Exam subject paper added'
                    : 'Exam subject paper updated',
              });
            }}
          />
        ) : null}

        {scheduleDialogExam ? (
          <Dialog
            open
            onClose={() => setScheduleDialogExam(null)}
            title={`${scheduleDialogExam.name} — Paper Schedule`}
            description="Read-only schedule for your assigned classes."
          >
            {scheduleDialogSubjects.loading ? (
              <LoadingSkeleton rows={3} />
            ) : scheduleDialogSubjects.errorMsg ? (
              <ErrorBanner
                title="Could not load paper schedule"
                message={scheduleDialogSubjects.errorMsg}
                onRetry={scheduleDialogSubjects.reload}
              />
            ) : scheduleDialogSubjects.data.length === 0 ? (
              <EmptyState
                variant="plain"
                title="No papers scheduled"
                description="No subject papers are listed for your assigned classes in this examination."
              />
            ) : (
              <Table variant="default">
                <TableHeader>
                  <TableRow>
                    <TableHead>Class</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Pass / Max</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {scheduleDialogSubjects.data.map((es) => (
                    <TableRow key={es.id}>
                      <TableCell className="font-medium text-fk-ink">
                        {classLabel(es.classId)}
                      </TableCell>
                      <TableCell>{subjectLabel(es.subjectId)}</TableCell>
                      <TableCell className="font-mono text-xs text-fk-muted">
                        {es.examDate}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-right tabular-nums">
                        {es.passingMarks} / {es.maxMarks}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Dialog>
        ) : null}
      </div>
    </PortalShell>
  );
}
