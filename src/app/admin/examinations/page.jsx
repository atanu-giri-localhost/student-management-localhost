'use client';

import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalTabs } from '@/components/layout/portal-tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { CalendarIcon, PlusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const EXAM_TYPES = ['UNIT_TEST', 'MONTHLY_TEST', 'HALF_YEARLY', 'FINAL'];

const ExamFormDialog = lazy(() =>
  import('@/components/performance/exam-form-dialog').then((m) => ({ default: m.ExamFormDialog }))
);
const ExamSubjectDialog = lazy(() =>
  import('@/components/performance/exam-subject-dialog').then((m) => ({
    default: m.ExamSubjectDialog,
  }))
);
const MarksEntryPanel = lazy(() =>
  import('@/components/performance/marks-entry-panel').then((m) => ({ default: m.MarksEntryPanel }))
);
const ReportCardView = lazy(() =>
  import('@/components/performance/report-card-view').then((m) => ({ default: m.ReportCardView }))
);

const TABS = [
  { key: 'exams', label: 'Examinations' },
  { key: 'marks', label: 'Exam Subjects & Marks' },
  { key: 'results', label: 'Class Results & Report Cards' },
  { key: 'scales', label: 'Grading Scales & Daily Performance' },
];

const VALID_TABS = new Set(['exams', 'marks', 'results', 'scales']);

const PERFORMANCE_CATEGORIES = ['CLASS_TEST', 'HOMEWORK', 'CLASSWORK', 'GENERAL'];
const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function formatLabel(value) {
  if (!value) return '—';
  return String(value)
    .toLowerCase()
    .split('_')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

export default function AdminExaminationsPage() {
  return (
    <Suspense
      fallback={
        <PageContainer size="wide" padding="default">
          <LoadingSkeleton rows={4} />
        </PageContainer>
      }
    >
      <AdminExaminationsContent />
    </Suspense>
  );
}

function AdminExaminationsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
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

  const rawTab = searchParams?.get('tab');
  const activeTab = rawTab && VALID_TABS.has(rawTab) ? rawTab : 'exams';
  const { toast, showToast, clearToast } = useToastState();

  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const subjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);

  const activeSession = sessions.data.find((s) => s.isActive) || sessions.data[0] || null;
  const sessionMap = useMemo(() => new Map(sessions.data.map((s) => [s.id, s.name])), [sessions.data]);
  const classOptions = useMemo(
    () =>
      classes.data.map((c) => ({
        id: c.id,
        name: c.name,
        section: c.section ?? null,
        label: `${c.name}${c.section ? ` - ${c.section}` : ''}`,
      })),
    [classes.data]
  );
  const subjectMap = useMemo(
    () => Object.fromEntries(subjects.data.map((s) => [s.id, { name: s.name, code: s.code }])),
    [subjects.data]
  );

  const classLabel = (id) => {
    const c = classes.data.find((x) => x.id === id);
    return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : id || '—';
  };
  const subjectLabel = (id) => {
    const s = subjects.data.find((x) => x.id === id);
    return s ? `${s.code} — ${s.name}` : id || '—';
  };

  // Tab 1: Examinations
  const [examFilters, setExamFilters] = useState({ academicSessionId: '', examType: '', isPublished: '' });
  const list = usePaginatedList(isAuthorized ? '/api/v1/examinations' : null, {
    pageSize: 25,
    filters: examFilters,
  });
  const allExamsLookup = useApiList(isAuthorized ? '/api/v1/examinations?pageSize=100' : null);

  const [examDialog, setExamDialog] = useState(null); // { mode, item? }
  const [togglingPublishId, setTogglingPublishId] = useState('');

  // Tab 2: Exam Subjects & Marks
  const [marksExamId, setMarksExamId] = useState('');
  const [marksClassFilter, setMarksClassFilter] = useState('');
  const effectiveMarksExamId = marksExamId || allExamsLookup.data[0]?.id || '';
  const selectedMarksExam = allExamsLookup.data.find((e) => e.id === effectiveMarksExamId) || null;

  const examSubjectsUrl =
    isAuthorized && effectiveMarksExamId
      ? `/api/v1/examinations/${effectiveMarksExamId}/subjects?pageSize=100${
          marksClassFilter ? `&classId=${marksClassFilter}` : ''
        }`
      : null;
  const examSubjects = useApiList(examSubjectsUrl);

  const [examSubjectDialog, setExamSubjectDialog] = useState(null); // { mode, item? }
  const [selectedExamSubject, setSelectedExamSubject] = useState(null);

  // Tab 3: Class Results & Report Cards
  const [resultsExamId, setResultsExamId] = useState('');
  const [resultsClassId, setResultsClassId] = useState('');
  const [resultsPage, setResultsPage] = useState(1);
  const effectiveResultsExamId = resultsExamId || allExamsLookup.data[0]?.id || '';
  const effectiveResultsClassId = resultsClassId || classes.data[0]?.id || '';

  const [classResultsData, setClassResultsData] = useState(null);
  const [classResultsLoading, setClassResultsLoading] = useState(false);
  const [classResultsError, setClassResultsError] = useState('');
  const [reportCardTarget, setReportCardTarget] = useState(null);

  const loadClassResults = useCallback(async () => {
    if (!isAuthorized || !effectiveResultsExamId || !effectiveResultsClassId) {
      setClassResultsData(null);
      return;
    }
    setClassResultsLoading(true);
    setClassResultsError('');
    try {
      const res = await apiFetch(
        `/api/v1/examinations/${effectiveResultsExamId}/results?classId=${effectiveResultsClassId}&page=${resultsPage}&pageSize=25`
      );
      setClassResultsData(res?.data ?? null);
    } catch (err) {
      setClassResultsError(err?.message || 'Unable to load class results.');
      setClassResultsData(null);
    } finally {
      setClassResultsLoading(false);
    }
  }, [isAuthorized, effectiveResultsExamId, effectiveResultsClassId, resultsPage]);

  useEffect(() => {
    if (activeTab !== 'results') return undefined;
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      await loadClassResults();
    });
    return () => {
      active = false;
    };
  }, [activeTab, loadClassResults]);

  // Tab 4: Grading Scales & Daily Performance
  const [scaleFilters, setScaleFilters] = useState({ academicSessionId: '', isActive: '' });
  const gradingScales = usePaginatedList(isAuthorized ? '/api/v1/grading-scales' : null, {
    pageSize: 25,
    filters: scaleFilters,
  });
  const [scaleDialog, setScaleDialog] = useState(null); // { mode, item? }
  const [togglingScaleId, setTogglingScaleId] = useState('');

  const [perfFilters, setPerfFilters] = useState({ category: '', subjectId: '' });
  const performanceRecords = usePaginatedList(isAuthorized ? '/api/v1/performance/records' : null, {
    pageSize: 25,
    filters: perfFilters,
  });
  const perfEnrollments = useApiList(
    isAuthorized && activeTab === 'scales' ? '/api/v1/enrollments?pageSize=100' : null
  );
  const perfStudents = useApiList(
    isAuthorized && activeTab === 'scales' ? '/api/v1/students?pageSize=100' : null
  );
  const perfStudentMap = useMemo(
    () => new Map(perfStudents.data.map((s) => [s.id, s])),
    [perfStudents.data]
  );
  const perfEnrollmentMap = useMemo(
    () => new Map(perfEnrollments.data.map((e) => [e.id, e])),
    [perfEnrollments.data]
  );
  const resolvePerfStudent = useCallback(
    (enrollmentId) => {
      if (!enrollmentId) return null;
      const enr = perfEnrollmentMap.get(enrollmentId);
      if (!enr) return null;
      return perfStudentMap.get(enr.studentId) || null;
    },
    [perfEnrollmentMap, perfStudentMap]
  );
  const [perfDialogOpen, setPerfDialogOpen] = useState(false);
  const hasTeacherProfile = Boolean(sessionData?.profiles?.teacherProfileId);

  async function handleTogglePublish(exam) {
    if (!exam?.id) return;
    setTogglingPublishId(exam.id);
    try {
      const res = await apiFetch(`/api/v1/examinations/${exam.id}`, {
        method: 'PATCH',
        body: { isPublished: !exam.isPublished },
      });
      const updated = res?.data;
      list.reload();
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

  async function handleToggleScaleActive(scale) {
    if (!scale?.id) return;
    setTogglingScaleId(scale.id);
    try {
      await apiFetch(`/api/v1/grading-scales/${scale.id}`, {
        method: 'PATCH',
        body: { isActive: !scale.isActive },
      });
      gradingScales.reload();
      showToast({
        variant: 'success',
        title: !scale.isActive ? 'Grade band activated' : 'Grade band deactivated',
        message: `${scale.name} · ${scale.gradeLabel}`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Could not update grade band',
        message: err?.message || 'Update failed.',
      });
    } finally {
      setTogglingScaleId('');
    }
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
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </PageContainer>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const activeExamFilterCount = [
    examFilters.academicSessionId,
    examFilters.examType,
    examFilters.isPublished,
  ].filter(Boolean).length;
  const activeScaleFilterCount = [scaleFilters.academicSessionId, scaleFilters.isActive].filter(Boolean).length;
  const activePerfFilterCount = [perfFilters.category, perfFilters.subjectId].filter(Boolean).length;

  const pageHeaderAction =
    activeTab === 'exams' ? (
      <Button
        disabled={sessions.data.length === 0}
        onClick={() => setExamDialog({ mode: 'create' })}
        className="bg-navy text-white hover:bg-navy-2 max-sm:min-h-[44px]"
      >
        <PlusIcon className="h-4 w-4" />
        <span>Create Examination</span>
      </Button>
    ) : activeTab === 'marks' ? (
      <Button
        disabled={!selectedMarksExam || classes.data.length === 0 || subjects.data.length === 0}
        onClick={() => setExamSubjectDialog({ mode: 'create' })}
        className="bg-navy text-white hover:bg-navy-2 max-sm:min-h-[44px]"
      >
        <PlusIcon className="h-4 w-4" />
        <span>Add Exam Subject</span>
      </Button>
    ) : null;

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Examinations"
      activePath={`/admin/examinations?tab=${activeTab}`}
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
        targetPortalKey="admin"
        targetPortalLabel="Admin"
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-5 lg:space-y-6">
          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          <PageHeader
            title="Examinations"
            pill={activeSession?.name}
            pillIcon={<CalendarIcon className="h-3.5 w-3.5 shrink-0 text-gold-text" />}
            description="Create examinations, schedule subject papers, enter marks, publish results, and manage grading scales."
            actions={pageHeaderAction}
            className="print:hidden"
          />

          <PortalTabs
            tabs={TABS}
            activeKey={activeTab}
            onChange={(key) => router.push(`/admin/examinations?tab=${key}`)}
            ariaLabel="Examinations console tabs"
            className="lg:hidden print:hidden"
          />

          {/* TAB 1: EXAMINATIONS */}
          {activeTab === 'exams' ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg text-navy">Exam List</CardTitle>
                <CardDescription className="text-xs sm:text-sm">Create exams, edit dates, and control student/parent result publication.</CardDescription>
              </CardHeader>
              <ListControls
                filters={
                  <>
                    <Select
                      value={examFilters.academicSessionId}
                      onChange={(e) => setExamFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                      className="w-full sm:h-9 sm:w-44"
                      aria-label="Filter by academic session"
                    >
                      <option value="">All sessions</option>
                      {sessions.data.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                      ))}
                    </Select>
                    <Select
                      value={examFilters.examType}
                      onChange={(e) => setExamFilters((f) => ({ ...f, examType: e.target.value }))}
                      className="w-full sm:h-9 sm:w-40"
                      aria-label="Filter by exam type"
                    >
                      <option value="">All types</option>
                      {EXAM_TYPES.map((t) => (
                        <option key={t} value={t}>{formatLabel(t)}</option>
                      ))}
                    </Select>
                    <Select
                      value={examFilters.isPublished}
                      onChange={(e) => setExamFilters((f) => ({ ...f, isPublished: e.target.value }))}
                      className="w-full sm:h-9 sm:w-40"
                      aria-label="Filter by publication"
                    >
                      <option value="">All statuses</option>
                      <option value="true">Published</option>
                      <option value="false">Draft</option>
                    </Select>
                  </>
                }
                activeFilterCount={activeExamFilterCount}
                onClearFilters={() => setExamFilters({ academicSessionId: '', examType: '', isPublished: '' })}
                showPagination={false}
              />
              <CardContent className="p-0">
                {list.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : list.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load examinations" message={list.errorMsg} onRetry={list.reload} /></div>
                ) : list.data.length === 0 ? (
                  <div className="p-4"><EmptyState variant="plain" title="No examinations" description="Create an examination to configure subject papers and marks." /></div>
                ) : (
                  <>
                    <div className="space-y-3 p-4 lg:hidden">
                      {list.data.map((e) => (
                        <div
                          key={e.id}
                          className="space-y-3 rounded-xl border border-line bg-cream/40 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-navy">{e.name}</p>
                              <p className="mt-0.5 text-xs text-fk-muted">
                                {sessionMap.get(e.academicSessionId) || 'Session'} · {formatLabel(e.examType)}
                              </p>
                            </div>
                            <Badge variant={e.isPublished ? 'success' : 'warning'} className="shrink-0">
                              {e.isPublished ? 'PUBLISHED' : 'DRAFT'}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fk-muted">
                            {e.classId ? (
                              <Badge variant="info">{classLabel(e.classId)}</Badge>
                            ) : (
                              <span>Session-wide</span>
                            )}
                            <span className="font-mono tabular-nums">
                              {e.startDate} → {e.endDate}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2 border-t border-line pt-2.5">
                            <Button
                              variant="outline"
                              size="sm"
                              className="max-sm:min-h-[44px]"
                              onClick={() => {
                                setMarksExamId(e.id);
                                setSelectedExamSubject(null);
                                router.push('/admin/examinations?tab=marks');
                              }}
                            >
                              Papers &amp; Marks
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="max-sm:min-h-[44px]"
                              onClick={() => {
                                setResultsExamId(e.id);
                                setResultsPage(1);
                                setReportCardTarget(null);
                                router.push('/admin/examinations?tab=results');
                              }}
                            >
                              Results
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="max-sm:min-h-[44px]"
                              disabled={togglingPublishId === e.id}
                              onClick={() => handleTogglePublish(e)}
                            >
                              {togglingPublishId === e.id
                                ? 'Updating…'
                                : e.isPublished
                                  ? 'Unpublish'
                                  : 'Publish'}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="max-sm:min-h-[44px]"
                              onClick={() => setExamDialog({ mode: 'edit', item: e })}
                            >
                              Edit
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="hidden lg:block">
                      <Table variant="plain">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Sl No</TableHead>
                            <TableHead>Exam</TableHead>
                            <TableHead>Scope</TableHead>
                            <TableHead>Session</TableHead>
                            <TableHead>Type</TableHead>
                            <TableHead>Window</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {list.data.map((e, i) => (
                            <TableRow key={e.id}>
                              <TableCell className="whitespace-nowrap tabular-nums text-fk-muted">
                                {(list.page - 1) * list.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="font-medium text-fk-ink">{e.name}</TableCell>
                              <TableCell>
                                {e.classId ? (
                                  <Badge variant="info">{classLabel(e.classId)}</Badge>
                                ) : (
                                  <span className="text-xs text-fk-muted">Session-wide</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {sessionMap.get(e.academicSessionId) || '—'}
                              </TableCell>
                              <TableCell>{formatLabel(e.examType)}</TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted tabular-nums">
                                {e.startDate} → {e.endDate}
                              </TableCell>
                              <TableCell>
                                <Badge variant={e.isPublished ? 'success' : 'warning'}>
                                  {e.isPublished ? 'PUBLISHED' : 'DRAFT'}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                      setMarksExamId(e.id);
                                      setSelectedExamSubject(null);
                                      router.push('/admin/examinations?tab=marks');
                                    }}
                                  >
                                    Papers &amp; Marks
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                      setResultsExamId(e.id);
                                      setResultsPage(1);
                                      setReportCardTarget(null);
                                      router.push('/admin/examinations?tab=results');
                                    }}
                                  >
                                    Results
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={togglingPublishId === e.id}
                                    onClick={() => handleTogglePublish(e)}
                                  >
                                    {togglingPublishId === e.id
                                      ? 'Updating…'
                                      : e.isPublished
                                        ? 'Unpublish'
                                        : 'Publish'}
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setExamDialog({ mode: 'edit', item: e })}
                                  >
                                    Edit
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </>
                )}
              </CardContent>
              <div className="border-t border-fk-border px-4 py-3 sm:px-5">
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
          ) : null}

          {/* TAB 2: EXAM SUBJECTS & MARKS ENTRY */}
          {activeTab === 'marks' ? (
            <div className="space-y-5 lg:space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg text-navy">Exam Subjects (Papers)</CardTitle>
                  <CardDescription className="text-xs sm:text-sm">Schedule class/subject papers, max/passing marks, and enter student marks.</CardDescription>
                </CardHeader>
                <div className="grid gap-4 border-b border-fk-border px-4 pb-4 sm:grid-cols-2 sm:px-5">
                  <div className="space-y-1.5">
                    <Label htmlFor="mk-exam">Examination</Label>
                    <Select
                      id="mk-exam"
                      value={effectiveMarksExamId}
                      onChange={(e) => {
                        setMarksExamId(e.target.value);
                        setSelectedExamSubject(null);
                      }}
                    >
                      {allExamsLookup.data.length === 0 ? <option value="">No examinations</option> : null}
                      {allExamsLookup.data.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name} ({sessionMap.get(e.academicSessionId) || 'Session'}) · {e.classId ? classLabel(e.classId) : 'Session-wide'} · {e.isPublished ? 'Published' : 'Draft'}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mk-class">Filter by Class</Label>
                    <Select
                      id="mk-class"
                      value={marksClassFilter}
                      onChange={(e) => {
                        setMarksClassFilter(e.target.value);
                        setSelectedExamSubject(null);
                      }}
                    >
                      <option value="">All classes</option>
                      {classes.data.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                      ))}
                    </Select>
                  </div>
                </div>
                <CardContent className="p-0">
                  {!effectiveMarksExamId ? (
                    <div className="p-4"><EmptyState variant="plain" title="Select an examination" description="Create an examination first to configure subject papers." /></div>
                  ) : examSubjects.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={3} /></div>
                  ) : examSubjects.errorMsg ? (
                    <div className="p-4"><ErrorBanner title="Could not load exam subjects" message={examSubjects.errorMsg} onRetry={examSubjects.reload} /></div>
                  ) : examSubjects.data.length === 0 ? (
                    <div className="p-4"><EmptyState variant="plain" title="No papers scheduled" description="Use Add Exam Subject above to schedule a paper for a class." /></div>
                  ) : (
                    <>
                      <div className="space-y-3 p-4 lg:hidden">
                        {examSubjects.data.map((es) => (
                          <div
                            key={es.id}
                            className="space-y-2.5 rounded-xl border border-line bg-cream/40 p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-navy">{subjectLabel(es.subjectId)}</p>
                                <p className="text-xs text-fk-muted">{classLabel(es.classId)}</p>
                              </div>
                              <span className="shrink-0 font-mono text-xs font-medium text-fk-ink tabular-nums">
                                {es.passingMarks} / {es.maxMarks}
                              </span>
                            </div>
                            <p className="font-mono text-xs text-fk-muted tabular-nums">
                              Exam date: {es.examDate}
                            </p>
                            <div className="grid grid-cols-2 gap-2 border-t border-line pt-2.5">
                              <Button
                                variant={selectedExamSubject?.id === es.id ? 'default' : 'outline'}
                                size="sm"
                                className="max-sm:min-h-[44px]"
                                onClick={() => setSelectedExamSubject(es)}
                              >
                                {selectedExamSubject?.id === es.id ? 'Editing Marks' : 'Enter Marks'}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="max-sm:min-h-[44px]"
                                onClick={() => setExamSubjectDialog({ mode: 'edit', item: es })}
                              >
                                Edit Paper
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="hidden lg:block">
                        <Table variant="plain">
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
                                <TableCell className="font-medium text-fk-ink">{classLabel(es.classId)}</TableCell>
                                <TableCell>{subjectLabel(es.subjectId)}</TableCell>
                                <TableCell className="font-mono text-xs text-fk-muted tabular-nums">{es.examDate}</TableCell>
                                <TableCell className="font-mono text-xs lg:text-right tabular-nums">
                                  {es.passingMarks} / {es.maxMarks}
                                </TableCell>
                                <TableCell className="text-right">
                                  <div className="inline-flex items-center gap-2">
                                    <Button
                                      variant={selectedExamSubject?.id === es.id ? 'default' : 'outline'}
                                      size="sm"
                                      onClick={() => setSelectedExamSubject(es)}
                                    >
                                      {selectedExamSubject?.id === es.id ? 'Editing Marks' : 'Enter Marks'}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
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
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

              {selectedExamSubject && selectedMarksExam ? (
                <Suspense fallback={<LoadingSkeleton variant="table" rows={6} columns={5} />}>
                  <MarksEntryPanel
                    key={selectedExamSubject.id}
                    exam={selectedMarksExam}
                    examSubject={selectedExamSubject}
                    classLabel={classLabel(selectedExamSubject.classId)}
                    subjectLabel={subjectLabel(selectedExamSubject.subjectId)}
                    rosterMode="admin"
                    onSaved={() => {
                      showToast({
                        variant: 'success',
                        title: 'Marks saved',
                        message: `Updated marks for ${subjectLabel(selectedExamSubject.subjectId)}.`,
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
                </Suspense>
              ) : null}
            </div>
          ) : null}

          {/* TAB 3: CLASS RESULTS & REPORT CARDS */}
          {activeTab === 'results' ? (
            <div className="space-y-5 lg:space-y-6">
              <Card className="print:hidden">
                <CardHeader>
                  <CardTitle className="text-lg text-navy">Class Results Sheet</CardTitle>
                  <CardDescription className="text-xs sm:text-sm">
                    Consolidated grades, percentages, and printable student report cards.
                  </CardDescription>
                </CardHeader>
                <div className="grid gap-4 border-b border-fk-border px-4 pb-4 sm:grid-cols-2 sm:px-5">
                  <div className="space-y-1.5">
                    <Label htmlFor="res-exam">Examination</Label>
                    <Select
                      id="res-exam"
                      value={effectiveResultsExamId}
                      onChange={(e) => {
                        setResultsExamId(e.target.value);
                        setResultsPage(1);
                        setReportCardTarget(null);
                      }}
                    >
                      {allExamsLookup.data.length === 0 ? <option value="">No examinations</option> : null}
                      {allExamsLookup.data.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name} ({sessionMap.get(e.academicSessionId) || 'Session'})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="res-class">Class</Label>
                    <Select
                      id="res-class"
                      value={effectiveResultsClassId}
                      onChange={(e) => {
                        setResultsClassId(e.target.value);
                        setResultsPage(1);
                        setReportCardTarget(null);
                      }}
                    >
                      {classes.data.length === 0 ? <option value="">No classes</option> : null}
                      {classes.data.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                      ))}
                    </Select>
                  </div>
                </div>
                <CardContent className="p-0">
                  {classResultsLoading ? (
                    <div className="p-4"><LoadingSkeleton rows={4} /></div>
                  ) : classResultsError ? (
                    <div className="p-4"><ErrorBanner title="Could not load class results" message={classResultsError} onRetry={loadClassResults} /></div>
                  ) : !classResultsData || !Array.isArray(classResultsData.results) || classResultsData.results.length === 0 ? (
                    <div className="p-4">
                      <EmptyState
                        variant="plain"
                        title="No class results"
                        description="Ensure active students are enrolled in this class and exam subjects have been configured."
                      />
                    </div>
                  ) : (
                    <>
                      <div className="space-y-3 p-4 lg:hidden">
                        {classResultsData.results.map((r) => {
                          const outcome = r.overallPassed ? 'PASS' : r.incomplete ? 'INCOMPLETE' : 'FAIL';
                          const outcomeVar = r.overallPassed ? 'success' : r.incomplete ? 'warning' : 'danger';
                          return (
                            <div
                              key={r.enrollmentId}
                              className="space-y-2.5 rounded-xl border border-line bg-cream/40 p-3.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-semibold text-navy">{r.fullName}</p>
                                  <p className="font-mono text-[11px] text-fk-muted">
                                    {r.admissionNumber}{r.rollNumber ? ` · Roll ${r.rollNumber}` : ''}
                                  </p>
                                </div>
                                <Badge variant={outcomeVar} className="shrink-0">{outcome}</Badge>
                              </div>
                              <div className="grid grid-cols-3 gap-2 text-xs">
                                <div>
                                  <p className="text-[11px] text-fk-muted">Marks</p>
                                  <p className="font-mono font-medium tabular-nums text-fk-ink">
                                    {r.totalMarksObtained} / {r.gradedMaxMarks}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[11px] text-fk-muted">Percent</p>
                                  <p className="font-semibold tabular-nums text-navy">
                                    {r.percentage !== null && r.percentage !== undefined ? `${r.percentage}%` : '—'}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[11px] text-fk-muted">Grade</p>
                                  <p className="font-medium text-fk-ink">{r.grade?.gradeLabel || '—'}</p>
                                </div>
                              </div>
                              <Button
                                variant="outline"
                                size="sm"
                                className="w-full max-sm:min-h-[44px]"
                                onClick={() =>
                                  setReportCardTarget({
                                    ...r,
                                    examination: classResultsData.examination,
                                  })
                                }
                              >
                                View / Print Report Card
                              </Button>
                            </div>
                          );
                        })}
                      </div>

                      <div className="hidden lg:block">
                        <Table variant="plain">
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
                              const outcome = r.overallPassed ? 'PASS' : r.incomplete ? 'INCOMPLETE' : 'FAIL';
                              const outcomeVar = r.overallPassed ? 'success' : r.incomplete ? 'warning' : 'danger';
                              return (
                                <TableRow key={r.enrollmentId}>
                                  <TableCell className="font-mono text-xs text-fk-muted">
                                    {r.rollNumber || '—'}
                                  </TableCell>
                                  <TableCell>
                                    <div className="font-medium text-fk-ink">{r.fullName}</div>
                                    <div className="font-mono text-[11px] text-fk-muted">{r.admissionNumber}</div>
                                  </TableCell>
                                  <TableCell className="font-mono text-xs lg:text-right tabular-nums">
                                    {r.totalMarksObtained} / {r.gradedMaxMarks}
                                  </TableCell>
                                  <TableCell className="font-semibold text-fk-ink lg:text-right tabular-nums">
                                    {r.percentage !== null && r.percentage !== undefined ? `${r.percentage}%` : '—'}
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
                      </div>
                    </>
                  )}
                </CardContent>
                {classResultsData?.pagination ? (
                  <div className="border-t border-fk-border px-4 py-3 sm:px-5">
                    <ListPagination
                      page={resultsPage}
                      totalPages={Math.max(1, classResultsData.pagination.totalPages || 1)}
                      total={classResultsData.pagination.total ?? classResultsData.results?.length ?? 0}
                      pageSize={classResultsData.pagination.pageSize ?? 25}
                      onPageChange={(p) => setResultsPage(Math.max(1, p))}
                      loading={classResultsLoading}
                    />
                  </div>
                ) : null}
              </Card>

              {reportCardTarget ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between print:hidden">
                    <h3 className="text-sm font-semibold text-navy">
                      Printable Report Card Preview
                    </h3>
                    <Button variant="ghost" size="sm" className="max-sm:min-h-[44px]" onClick={() => setReportCardTarget(null)}>
                      Close Preview
                    </Button>
                  </div>
                  <Suspense fallback={<LoadingSkeleton variant="table" rows={6} columns={5} />}>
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
                  </Suspense>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* TAB 4: GRADING SCALES & DAILY PERFORMANCE */}
          {activeTab === 'scales' ? (
            <div className="space-y-5 lg:space-y-6">
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <CardTitle className="text-lg text-navy">Grading Scales</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">Non-overlapping percentage bands per session (or Global when session is omitted).</CardDescription>
                  </div>
                  <Button
                    size="sm"
                    className="shrink-0 bg-navy text-white hover:bg-navy-2 max-sm:min-h-[44px]"
                    onClick={() => setScaleDialog({ mode: 'create' })}
                  >
                    + Add Grade Band
                  </Button>
                </CardHeader>
                <ListControls
                  filters={
                    <>
                      <Select
                        value={scaleFilters.academicSessionId}
                        onChange={(e) => setScaleFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                        className="w-full sm:h-9 sm:w-44"
                        aria-label="Filter grading scales by scope or session"
                      >
                        <option value="">All scopes</option>
                        {sessions.data.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                        ))}
                      </Select>
                      <Select
                        value={scaleFilters.isActive}
                        onChange={(e) => setScaleFilters((f) => ({ ...f, isActive: e.target.value }))}
                        className="w-full sm:h-9 sm:w-36"
                        aria-label="Filter grading scales by active status"
                      >
                        <option value="">All states</option>
                        <option value="true">Active</option>
                        <option value="false">Inactive</option>
                      </Select>
                    </>
                  }
                  activeFilterCount={activeScaleFilterCount}
                  onClearFilters={() => setScaleFilters({ academicSessionId: '', isActive: '' })}
                  showPagination={false}
                />
                <CardContent className="p-0">
                  {gradingScales.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={4} /></div>
                  ) : gradingScales.errorMsg ? (
                    <div className="p-4"><ErrorBanner title="Could not load grading scales" message={gradingScales.errorMsg} onRetry={gradingScales.reload} /></div>
                  ) : gradingScales.data.length === 0 ? (
                    <div className="p-4"><EmptyState variant="plain" title="No grading scales" description="Create grade bands (e.g., A+ 90–100%) to compute grades on report cards." /></div>
                  ) : (
                    <>
                      <div className="space-y-3 p-4 lg:hidden">
                        {gradingScales.data.map((gs) => (
                          <div
                            key={gs.id}
                            className="space-y-2.5 rounded-xl border border-line bg-cream/40 p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-navy">
                                  {gs.gradeLabel} · <span className="font-medium text-fk-ink">{gs.name}</span>
                                </p>
                                <p className="text-xs text-fk-muted">
                                  {gs.academicSessionId ? (sessionMap.get(gs.academicSessionId) || 'Session') : 'Global'} · {gs.minPercentage}% – {gs.maxPercentage}%
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <Badge variant={gs.isPassing ? 'success' : 'danger'}>{gs.isPassing ? 'PASS' : 'FAIL'}</Badge>
                                <Badge variant={gs.isActive ? 'success' : 'default'}>{gs.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fk-muted">
                              <span>GP: <strong className="font-mono text-fk-ink">{gs.gradePoint ?? '—'}</strong></span>
                              <span>Effective: <strong className="font-mono text-fk-ink">{gs.effectiveFrom}</strong></span>
                            </div>
                            <div className="grid grid-cols-2 gap-2 border-t border-line pt-2.5">
                              <Button
                                variant="outline"
                                size="sm"
                                className="max-sm:min-h-[44px]"
                                disabled={togglingScaleId === gs.id}
                                onClick={() => handleToggleScaleActive(gs)}
                              >
                                {togglingScaleId === gs.id ? 'Updating…' : gs.isActive ? 'Deactivate' : 'Activate'}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="max-sm:min-h-[44px]"
                                onClick={() => setScaleDialog({ mode: 'edit', item: gs })}
                              >
                                Edit
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="hidden lg:block">
                        <Table variant="plain">
                          <TableHeader>
                            <TableRow>
                              <TableHead>Sl No</TableHead>
                              <TableHead>Scale Name</TableHead>
                              <TableHead>Scope</TableHead>
                              <TableHead>Grade</TableHead>
                              <TableHead className="lg:text-right">Range (%)</TableHead>
                              <TableHead className="lg:text-right">GP</TableHead>
                              <TableHead>Pass?</TableHead>
                              <TableHead>Effective</TableHead>
                              <TableHead>Status</TableHead>
                              <TableHead className="text-right">Actions</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {gradingScales.data.map((gs, i) => (
                              <TableRow key={gs.id}>
                                <TableCell className="whitespace-nowrap tabular-nums text-fk-muted">
                                  {(gradingScales.page - 1) * gradingScales.pageSize + i + 1}
                                </TableCell>
                                <TableCell className="font-medium text-fk-ink">{gs.name}</TableCell>
                                <TableCell className="text-xs text-fk-muted">
                                  {gs.academicSessionId ? (sessionMap.get(gs.academicSessionId) || '—') : 'Global'}
                                </TableCell>
                                <TableCell className="font-semibold text-fk-ink">{gs.gradeLabel}</TableCell>
                                <TableCell className="font-mono text-xs lg:text-right tabular-nums">
                                  {gs.minPercentage}% – {gs.maxPercentage}%
                                </TableCell>
                                <TableCell className="font-mono text-xs text-fk-muted lg:text-right tabular-nums">
                                  {gs.gradePoint ?? '—'}
                                </TableCell>
                                <TableCell>
                                  <Badge variant={gs.isPassing ? 'success' : 'danger'}>{gs.isPassing ? 'PASS' : 'FAIL'}</Badge>
                                </TableCell>
                                <TableCell className="font-mono text-xs text-fk-muted">{gs.effectiveFrom}</TableCell>
                                <TableCell>
                                  <Badge variant={gs.isActive ? 'success' : 'default'}>{gs.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>
                                </TableCell>
                                <TableCell className="text-right">
                                  <div className="inline-flex items-center gap-2">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      disabled={togglingScaleId === gs.id}
                                      onClick={() => handleToggleScaleActive(gs)}
                                    >
                                      {togglingScaleId === gs.id ? 'Updating…' : gs.isActive ? 'Deactivate' : 'Activate'}
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setScaleDialog({ mode: 'edit', item: gs })}
                                    >
                                      Edit
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </>
                  )}
                </CardContent>
                <div className="border-t border-fk-border px-4 py-3 sm:px-5">
                  <ListPagination
                    page={gradingScales.page}
                    totalPages={gradingScales.totalPages}
                    total={gradingScales.total}
                    pageSize={gradingScales.pageSize}
                    onPageChange={gradingScales.setPage}
                    loading={gradingScales.loading}
                  />
                </div>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <CardTitle className="text-lg text-navy">Daily Performance &amp; Remarks</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">
                      Class tests, homework, classwork, and faculty remarks.
                      {!hasTeacherProfile ? ' Teacher profile required to record evaluations.' : ''}
                    </CardDescription>
                  </div>
                  {hasTeacherProfile ? (
                    <Button
                      size="sm"
                      className="shrink-0 bg-navy text-white hover:bg-navy-2 max-sm:min-h-[44px]"
                      onClick={() => setPerfDialogOpen(true)}
                    >
                      + Record Evaluation
                    </Button>
                  ) : null}
                </CardHeader>
                <ListControls
                  filters={
                    <>
                      <Select
                        value={perfFilters.category}
                        onChange={(e) => setPerfFilters((f) => ({ ...f, category: e.target.value }))}
                        className="w-full sm:h-9 sm:w-40"
                        aria-label="Filter performance records by category"
                      >
                        <option value="">All categories</option>
                        {PERFORMANCE_CATEGORIES.map((c) => (
                          <option key={c} value={c}>{formatLabel(c)}</option>
                        ))}
                      </Select>
                      <Select
                        value={perfFilters.subjectId}
                        onChange={(e) => setPerfFilters((f) => ({ ...f, subjectId: e.target.value }))}
                        className="w-full sm:h-9 sm:w-44"
                        aria-label="Filter performance records by subject"
                      >
                        <option value="">All subjects</option>
                        {subjects.data.map((sub) => (
                          <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>
                        ))}
                      </Select>
                    </>
                  }
                  activeFilterCount={activePerfFilterCount}
                  onClearFilters={() => setPerfFilters({ category: '', subjectId: '' })}
                  showPagination={false}
                />
                <CardContent className="p-0">
                  {performanceRecords.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={4} /></div>
                  ) : performanceRecords.errorMsg ? (
                    <div className="p-4"><ErrorBanner title="Could not load performance records" message={performanceRecords.errorMsg} onRetry={performanceRecords.reload} /></div>
                  ) : performanceRecords.data.length === 0 ? (
                    <div className="p-4"><EmptyState variant="plain" title="No daily performance records" description="Daily class tests, homework scores, and teacher remarks appear here." /></div>
                  ) : (
                    <>
                      <div className="space-y-3 p-4 lg:hidden">
                        {performanceRecords.data.map((pr) => {
                          const student = resolvePerfStudent(pr.enrollmentId);
                          return (
                            <div
                              key={pr.id}
                              className="space-y-2 rounded-xl border border-line bg-cream/40 p-3.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-semibold text-navy">
                                    {student
                                      ? student.fullName
                                      : perfEnrollments.loading || perfStudents.loading
                                        ? 'Loading…'
                                        : '—'}
                                  </p>
                                  <p className="text-xs text-fk-muted">
                                    {pr.subjectId ? subjectLabel(pr.subjectId) : 'General'} · {pr.category ? formatLabel(pr.category) : '—'}
                                  </p>
                                </div>
                                <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-navy">
                                  {pr.marksObtained !== null && pr.marksObtained !== undefined
                                    ? `${pr.marksObtained}${pr.maxMarks ? ` / ${pr.maxMarks}` : ''}`
                                    : '—'}
                                </span>
                              </div>
                              <p className="text-xs text-fk-ink">{pr.remarks || '—'}</p>
                              <p className="font-mono text-[11px] text-fk-muted">{pr.evaluationDate}</p>
                            </div>
                          );
                        })}
                      </div>

                      <div className="hidden lg:block">
                        <Table variant="plain">
                          <TableHeader>
                            <TableRow>
                              <TableHead>Sl No</TableHead>
                              <TableHead>Date</TableHead>
                              <TableHead>Category</TableHead>
                              <TableHead>Subject</TableHead>
                              <TableHead>Student</TableHead>
                              <TableHead className="lg:text-right">Score</TableHead>
                              <TableHead>Remarks</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {performanceRecords.data.map((pr, i) => {
                              const student = resolvePerfStudent(pr.enrollmentId);
                              return (
                                <TableRow key={pr.id}>
                                  <TableCell className="whitespace-nowrap tabular-nums text-fk-muted">
                                    {(performanceRecords.page - 1) * performanceRecords.pageSize + i + 1}
                                  </TableCell>
                                  <TableCell className="font-mono text-xs text-fk-muted">{pr.evaluationDate}</TableCell>
                                  <TableCell className="text-xs font-medium text-fk-muted">
                                    {pr.category ? formatLabel(pr.category) : '—'}
                                  </TableCell>
                                  <TableCell>
                                    {pr.subjectId ? subjectLabel(pr.subjectId) : 'General'}
                                  </TableCell>
                                  <TableCell>
                                    {student ? (
                                      <div>
                                        <div className="font-medium text-fk-ink">{student.fullName}</div>
                                        {student.admissionNumber ? (
                                          <div className="font-mono text-[11px] text-fk-muted">
                                            {student.admissionNumber}
                                          </div>
                                        ) : null}
                                      </div>
                                    ) : (
                                      <span className="font-mono text-xs text-fk-muted">
                                        {perfEnrollments.loading || perfStudents.loading
                                          ? 'Loading…'
                                          : '—'}
                                      </span>
                                    )}
                                  </TableCell>
                                  <TableCell className="font-mono text-xs lg:text-right tabular-nums">
                                    {pr.marksObtained !== null && pr.marksObtained !== undefined
                                      ? `${pr.marksObtained}${pr.maxMarks ? ` / ${pr.maxMarks}` : ''}`
                                      : '—'}
                                  </TableCell>
                                  <TableCell>{pr.remarks}</TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    </>
                  )}
                </CardContent>
                <div className="border-t border-fk-border px-4 py-3 sm:px-5">
                  <ListPagination
                    page={performanceRecords.page}
                    totalPages={performanceRecords.totalPages}
                    total={performanceRecords.total}
                    pageSize={performanceRecords.pageSize}
                    onPageChange={performanceRecords.setPage}
                    loading={performanceRecords.loading}
                  />
                </div>
              </Card>
            </div>
          ) : null}
        </div>

        {examDialog ? (
          <Suspense fallback={null}>
            <ExamFormDialog
              key={examDialog.item?.id || 'new-exam'}
              mode={examDialog.mode}
              item={examDialog.item}
              sessions={sessions.data}
              defaultSessionId={activeSession?.id || ''}
              classOptions={classOptions}
              requireClass={false}
              onClose={() => setExamDialog(null)}
              onSaved={(saved) => {
                list.reload();
                allExamsLookup.reload();
                showToast({
                  variant: 'success',
                  title: examDialog.mode === 'create' ? 'Examination created' : 'Examination updated',
                  message: saved?.name,
                });
              }}
            />
          </Suspense>
        ) : null}

        {examSubjectDialog && selectedMarksExam ? (
          <Suspense fallback={null}>
            <ExamSubjectDialog
              key={examSubjectDialog.item?.id || 'new-exam-subject'}
              mode={examSubjectDialog.mode}
              item={examSubjectDialog.item}
              exam={selectedMarksExam}
              classOptions={classOptions}
              subjects={subjects.data}
              onClose={() => setExamSubjectDialog(null)}
              onSaved={() => {
                examSubjects.reload();
                showToast({
                  variant: 'success',
                  title: examSubjectDialog.mode === 'create' ? 'Exam subject added' : 'Exam subject updated',
                });
              }}
            />
          </Suspense>
        ) : null}

        {scaleDialog ? (
          <GradingScaleDialog
            key={scaleDialog.item?.id || 'new-scale'}
            mode={scaleDialog.mode}
            item={scaleDialog.item}
            sessions={sessions.data}
            onClose={() => setScaleDialog(null)}
            onSaved={() => {
              gradingScales.reload();
              showToast({
                variant: 'success',
                title: scaleDialog.mode === 'create' ? 'Grading band created' : 'Grading band updated',
              });
            }}
          />
        ) : null}

        {perfDialogOpen ? (
          <PerformanceRecordDialog
            sessions={sessions.data}
            classes={classes.data}
            subjects={subjects.data}
            defaultSessionId={activeSession?.id || ''}
            onClose={() => setPerfDialogOpen(false)}
            onSaved={() => {
              performanceRecords.reload();
              showToast({
                variant: 'success',
                title: 'Performance record created',
              });
            }}
          />
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}

function GradingScaleDialog({ mode, item, sessions, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const [academicSessionId, setAcademicSessionId] = useState(item?.academicSessionId || '');
  const [name, setName] = useState(item?.name || 'Standard Scale');
  const [gradeLabel, setGradeLabel] = useState(item?.gradeLabel || '');
  const [minPercentage, setMinPercentage] = useState(item?.minPercentage !== undefined ? String(item.minPercentage) : '0');
  const [maxPercentage, setMaxPercentage] = useState(item?.maxPercentage !== undefined ? String(item.maxPercentage) : '100');
  const [gradePoint, setGradePoint] = useState(
    item?.gradePoint !== null && item?.gradePoint !== undefined ? String(item.gradePoint) : ''
  );
  const [isPassing, setIsPassing] = useState(item?.isPassing !== undefined ? Boolean(item.isPassing) : true);
  const [effectiveFrom, setEffectiveFrom] = useState(item?.effectiveFrom || todayIsoDate());
  const [isActive, setIsActive] = useState(item?.isActive !== undefined ? Boolean(item.isActive) : true);
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const payload = {
        academicSessionId: academicSessionId || null,
        name: name.trim(),
        gradeLabel: gradeLabel.trim(),
        minPercentage: Number(minPercentage),
        maxPercentage: Number(maxPercentage),
        gradePoint: gradePoint.trim() ? Number(gradePoint) : null,
        isPassing,
        effectiveFrom,
        isActive,
      };
      const url = isEdit ? `/api/v1/grading-scales/${item.id}` : '/api/v1/grading-scales';
      await submit(url, payload);
      onSaved();
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Edit Grading Band' : 'Add Grading Band'}
      titleClassName="text-base"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? (
          <ErrorBanner
            title={isEdit ? 'Could not update grading band' : 'Could not add grading band'}
            message={errorMsg}
          />
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Band identity &amp; percentage bounds</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="gs-name" required>Scale Name</Label>
              <Input id="gs-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Standard Scale" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gs-session">Academic Session (optional)</Label>
              <Select id="gs-session" value={academicSessionId} onChange={(e) => setAcademicSessionId(e.target.value)}>
                <option value="">Global (all sessions)</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gs-label" required>Grade Label</Label>
              <Input id="gs-label" value={gradeLabel} onChange={(e) => setGradeLabel(e.target.value)} required placeholder="A+" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gs-gp">Grade Point (optional)</Label>
              <Input id="gs-gp" type="number" step="0.1" min="0" value={gradePoint} onChange={(e) => setGradePoint(e.target.value)} placeholder="10" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gs-min" required>Min %</Label>
              <Input id="gs-min" type="number" step="0.01" min="0" max="100" value={minPercentage} onChange={(e) => setMinPercentage(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gs-max" required>Max %</Label>
              <Input id="gs-max" type="number" step="0.01" min="0" max="100" value={maxPercentage} onChange={(e) => setMaxPercentage(e.target.value)} required />
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Effective date &amp; grading flags</h3>
          <div className="space-y-1.5">
            <Label htmlFor="gs-eff" required>Effective From</Label>
            <Input id="gs-eff" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} required />
          </div>
          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex items-center gap-2 text-sm font-medium text-fk-ink">
              <input
                type="checkbox"
                checked={isPassing}
                onChange={(e) => setIsPassing(e.target.checked)}
                className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
              />
              Counts as Passing
            </label>
            <label className="flex items-center gap-2 text-sm font-medium text-fk-ink">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
              />
              Active
            </label>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Grade Band'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function PerformanceRecordDialog({ sessions, classes, subjects, defaultSessionId, onClose, onSaved }) {
  const [academicSessionId, setAcademicSessionId] = useState(defaultSessionId || sessions[0]?.id || '');
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [enrollmentId, setEnrollmentId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [evaluationDate, setEvaluationDate] = useState(() => todayIsoDate());
  const [category, setCategory] = useState('CLASS_TEST');
  const [marksObtained, setMarksObtained] = useState('');
  const [maxMarks, setMaxMarks] = useState('');
  const [remarks, setRemarks] = useState('');
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  const enrollments = useApiList(
    academicSessionId && classId
      ? `/api/v1/enrollments?academicSessionId=${academicSessionId}&classId=${classId}&enrollmentStatus=ACTIVE&pageSize=100`
      : null
  );
  const students = useApiList(
    academicSessionId && classId
      ? `/api/v1/students?academicSessionId=${academicSessionId}&classId=${classId}&pageSize=100`
      : null
  );

  const studentById = useMemo(() => new Map(students.data.map((s) => [s.id, s])), [students.data]);
  const effectiveEnrollmentId = enrollmentId || enrollments.data[0]?.id || '';

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      await submit('/api/v1/performance/records', {
        enrollmentId: effectiveEnrollmentId,
        subjectId: subjectId || null,
        evaluationDate,
        category,
        marksObtained: marksObtained.trim() ? Number(marksObtained) : null,
        maxMarks: maxMarks.trim() ? Number(maxMarks) : null,
        remarks: remarks.trim(),
      });
      onSaved();
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Record Daily Performance"
      titleClassName="text-base"
      description="Record daily class test score, homework, or remarks."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not record performance" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Student scope</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pr-session" required>Session</Label>
              <Select
                id="pr-session"
                value={academicSessionId}
                onChange={(e) => {
                  setAcademicSessionId(e.target.value);
                  setEnrollmentId('');
                }}
                required
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pr-class" required>Class</Label>
              <Select
                id="pr-class"
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setEnrollmentId('');
                }}
                required
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pr-enr" required>Student</Label>
              <Select id="pr-enr" value={effectiveEnrollmentId} onChange={(e) => setEnrollmentId(e.target.value)} required>
                {enrollments.data.map((enr) => {
                  const st = studentById.get(enr.studentId);
                  return (
                    <option key={enr.id} value={enr.id}>
                      {st ? `${st.fullName} (${st.admissionNumber})` : enr.id}
                    </option>
                  );
                })}
              </Select>
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Evaluation score &amp; remarks</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pr-cat" required>Category</Label>
              <Select id="pr-cat" value={category} onChange={(e) => setCategory(e.target.value)} required>
                {PERFORMANCE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pr-sub">Subject (optional)</Label>
              <Select id="pr-sub" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                <option value="">General</option>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pr-date" required>Date</Label>
              <Input id="pr-date" type="date" value={evaluationDate} onChange={(e) => setEvaluationDate(e.target.value)} required />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="pr-marks">Marks</Label>
                <Input id="pr-marks" type="number" step="0.5" min="0" value={marksObtained} onChange={(e) => setMarksObtained(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pr-max">Max</Label>
                <Input id="pr-max" type="number" step="0.5" min="1" value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pr-rem" required>Remarks</Label>
              <Input id="pr-rem" value={remarks} onChange={(e) => setRemarks(e.target.value)} required maxLength={1000} placeholder="Evaluation feedback…" />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !effectiveEnrollmentId || !remarks.trim()}>
            {loading ? 'Saving…' : 'Record Evaluation'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
