'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls } from '@/components/layout/list-controls';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { ReportCardView } from '@/components/performance/report-card-view';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const TABS = [
  { id: 'exams', label: 'Examinations' },
  { id: 'marks', label: 'Exam Subjects & Marks' },
  { id: 'results', label: 'Class Results & Report Cards' },
  { id: 'scales', label: 'Grading Scales & Daily Performance' },
];

const EXAM_TYPES = ['UNIT_TEST', 'MONTHLY_TEST', 'HALF_YEARLY', 'FINAL'];
const PERFORMANCE_CATEGORIES = ['CLASS_TEST', 'HOMEWORK', 'CLASSWORK', 'GENERAL'];

export default function AdminExaminationsPage() {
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

  const [activeTab, setActiveTab] = useState('exams');
  const { toast, showToast, clearToast } = useToastState();

  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const subjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);

  const activeSession = sessions.data.find((s) => s.isActive) || sessions.data[0] || null;
  const sessionMap = useMemo(() => new Map(sessions.data.map((s) => [s.id, s.name])), [sessions.data]);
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
  const totalExamsLookup = useApiList(isAuthorized ? '/api/v1/examinations?pageSize=1' : null);
  const publishedExamsLookup = useApiList(isAuthorized ? '/api/v1/examinations?isPublished=true&pageSize=1' : null);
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

  // Marks entry roster + existing marks
  const marksEnrollments = useApiList(
    isAuthorized && selectedMarksExam && selectedExamSubject
      ? `/api/v1/enrollments?academicSessionId=${selectedMarksExam.academicSessionId}&classId=${selectedExamSubject.classId}&enrollmentStatus=ACTIVE&pageSize=100`
      : null
  );
  const marksStudents = useApiList(
    isAuthorized && selectedMarksExam && selectedExamSubject
      ? `/api/v1/students?academicSessionId=${selectedMarksExam.academicSessionId}&classId=${selectedExamSubject.classId}&pageSize=100`
      : null
  );
  const existingExamMarks = useApiList(
    isAuthorized && selectedExamSubject
      ? `/api/v1/exam-marks?examSubjectId=${selectedExamSubject.id}&pageSize=100`
      : null
  );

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
  const activeScalesLookup = useApiList(isAuthorized ? '/api/v1/grading-scales?isActive=true&pageSize=1' : null);
  const [scaleDialog, setScaleDialog] = useState(null); // { mode, item? }
  const [togglingScaleId, setTogglingScaleId] = useState('');

  const [perfFilters, setPerfFilters] = useState({ category: '', subjectId: '' });
  const performanceRecords = usePaginatedList(isAuthorized ? '/api/v1/performance/records' : null, {
    pageSize: 25,
    filters: perfFilters,
  });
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
      publishedExamsLookup.reload();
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
      activeScalesLookup.reload();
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
  const totalExams = totalExamsLookup.total;
  const publishedTotal = publishedExamsLookup.total;
  const draftTotal = Math.max(0, totalExams - publishedTotal);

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
        targetPortalKey="admin"
        targetPortalLabel="Admin"
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-3.5 sm:space-y-6">
          <SectionHeader className="hidden sm:flex"
            title="Examinations & Performance"
            description="Schedule exams, configure papers, record marks, publish printable report cards, and manage grading scales."
          />

          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
            <StatCard title="Total Exams" value={totalExamsLookup.loading ? '—' : totalExams} subtitle="All sessions" />
            <StatCard title="Published" value={publishedExamsLookup.loading ? '—' : publishedTotal} subtitle="Visible to students/parents" />
            <StatCard title="Draft" value={totalExamsLookup.loading || publishedExamsLookup.loading ? '—' : draftTotal} subtitle="Unpublished" />
            <StatCard title="Active Grade Bands" value={activeScalesLookup.loading ? '—' : activeScalesLookup.total} subtitle="Grading scale rules" />
          </div>

          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 dark:border-slate-800 print:hidden" role="tablist" aria-label="Examinations console tabs">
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
                      ? 'rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white'
                      : 'rounded-lg px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: EXAMINATIONS */}
          {activeTab === 'exams' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Examinations</CardTitle>
                  <CardDescription>Create exams, edit dates, and control student/parent result publication.</CardDescription>
                </div>
                <Button
                  size="sm"
                  disabled={sessions.data.length === 0}
                  onClick={() => setExamDialog({ mode: 'create' })}
                >
                  + Create Examination
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={examFilters.academicSessionId}
                      onChange={(e) => setExamFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                      className="h-9 w-40"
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
                      className="h-9 w-40"
                      aria-label="Filter by exam type"
                    >
                      <option value="">All types</option>
                      {EXAM_TYPES.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </Select>
                    <Select
                      value={examFilters.isPublished}
                      onChange={(e) => setExamFilters((f) => ({ ...f, isPublished: e.target.value }))}
                      className="h-9 w-36"
                      aria-label="Filter by publication"
                    >
                      <option value="">All statuses</option>
                      <option value="true">Published</option>
                      <option value="false">Draft</option>
                    </Select>
                  </div>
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
                ) : list.data.length === 0 ? (
                  <div className="p-4"><EmptyState title="No examinations" description="Create an examination to configure subject papers and marks." /></div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Exam</th>
                          <th className="px-4 py-3">Session</th>
                          <th className="px-4 py-3">Type</th>
                          <th className="px-4 py-3">Window</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {list.data.map((e) => (
                          <tr key={e.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{e.name}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                              {sessionMap.get(e.academicSessionId) || e.academicSessionId.slice(0, 8)}
                            </td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{e.examType}</td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                              {e.startDate} → {e.endDate}
                            </td>
                            <td className="px-4 py-3">
                              <Badge variant={e.isPublished ? 'success' : 'warning'}>
                                {e.isPublished ? 'PUBLISHED' : 'DRAFT'}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setMarksExamId(e.id);
                                    setSelectedExamSubject(null);
                                    setActiveTab('marks');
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
                                    setActiveTab('results');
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
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* TAB 2: EXAM SUBJECTS & MARKS ENTRY */}
          {activeTab === 'marks' ? (
            <div className="space-y-3.5 sm:space-y-6">
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Exam Subjects (Papers)</CardTitle>
                    <CardDescription>Schedule class/subject papers, max/passing marks, and enter student marks.</CardDescription>
                  </div>
                  <Button
                    size="sm"
                    disabled={!selectedMarksExam || classes.data.length === 0 || subjects.data.length === 0}
                    onClick={() => setExamSubjectDialog({ mode: 'create' })}
                  >
                    + Add Exam Subject
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
                  <div className="grid gap-4 sm:grid-cols-2">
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
                            {e.name} ({sessionMap.get(e.academicSessionId) || 'Session'}) · {e.isPublished ? 'Published' : 'Draft'}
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

                  {!effectiveMarksExamId ? (
                    <EmptyState title="Select an examination" description="Create an examination first to configure subject papers." />
                  ) : examSubjects.loading ? (
                    <LoadingSkeleton rows={3} />
                  ) : examSubjects.errorMsg ? (
                    <ErrorBanner title="Could not load exam subjects" message={examSubjects.errorMsg} onRetry={examSubjects.reload} />
                  ) : examSubjects.data.length === 0 ? (
                    <EmptyState title="No papers scheduled" description="Click Add Exam Subject above to schedule a paper for a class." />
                  ) : (
                    <div className="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                      <table className="w-full min-w-full border-collapse text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-3">Class</th>
                            <th className="px-4 py-3">Subject</th>
                            <th className="px-4 py-3">Exam Date</th>
                            <th className="px-4 py-3">Pass / Max</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {examSubjects.data.map((es) => (
                            <tr key={es.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                              <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{classLabel(es.classId)}</td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{subjectLabel(es.subjectId)}</td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{es.examDate}</td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                                {es.passingMarks} / {es.maxMarks}
                              </td>
                              <td className="px-4 py-3 text-right">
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
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>

              {selectedExamSubject && selectedMarksExam ? (
                <MarksEntryPanel
                  key={selectedExamSubject.id}
                  exam={selectedMarksExam}
                  examSubject={selectedExamSubject}
                  classLabel={classLabel(selectedExamSubject.classId)}
                  subjectLabel={subjectLabel(selectedExamSubject.subjectId)}
                  enrollments={marksEnrollments.data}
                  students={marksStudents.data}
                  existingMarks={existingExamMarks.data}
                  loading={marksEnrollments.loading || marksStudents.loading || existingExamMarks.loading}
                  onSaved={() => {
                    existingExamMarks.reload();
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
              ) : null}
            </div>
          ) : null}

          {/* TAB 3: CLASS RESULTS & REPORT CARDS */}
          {activeTab === 'results' ? (
            <div className="space-y-3.5 sm:space-y-6">
              <Card className="print:hidden">
                <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                  <CardTitle>Class Results Sheet</CardTitle>
                  <CardDescription>Consolidated grades, percentages, and printable student report cards (`OD-09`).</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
                  <div className="grid gap-4 sm:grid-cols-2">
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

                  {classResultsLoading ? (
                    <LoadingSkeleton rows={4} />
                  ) : classResultsError ? (
                    <ErrorBanner title="Could not load class results" message={classResultsError} onRetry={loadClassResults} />
                  ) : !classResultsData || !Array.isArray(classResultsData.results) || classResultsData.results.length === 0 ? (
                    <EmptyState
                      title="No class results"
                      description="Ensure active students are enrolled in this class and exam subjects have been configured."
                    />
                  ) : (
                    <>
                      <div className="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                        <table className="w-full min-w-full border-collapse text-left text-sm">
                          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                            <tr>
                              <th className="px-4 py-3">Roll</th>
                              <th className="px-4 py-3">Student</th>
                              <th className="px-4 py-3">Marks</th>
                              <th className="px-4 py-3">Percentage</th>
                              <th className="px-4 py-3">Grade</th>
                              <th className="px-4 py-3">Outcome</th>
                              <th className="px-4 py-3 text-right">Report Card</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                            {classResultsData.results.map((r) => {
                              const outcome = r.overallPassed ? 'PASS' : r.incomplete ? 'INCOMPLETE' : 'FAIL';
                              const outcomeVar = r.overallPassed ? 'success' : r.incomplete ? 'warning' : 'danger';
                              return (
                                <tr key={r.enrollmentId} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                                  <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                                    {r.rollNumber || '—'}
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="font-medium text-slate-900 dark:text-slate-100">{r.fullName}</div>
                                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{r.admissionNumber}</div>
                                  </td>
                                  <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                                    {r.totalMarksObtained} / {r.gradedMaxMarks}
                                  </td>
                                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                                    {r.percentage !== null && r.percentage !== undefined ? `${r.percentage}%` : '—'}
                                  </td>
                                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                                    {r.grade?.gradeLabel || '—'}
                                  </td>
                                  <td className="px-4 py-3">
                                    <Badge variant={outcomeVar}>{outcome}</Badge>
                                  </td>
                                  <td className="px-4 py-3 text-right">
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
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {classResultsData.pagination && classResultsData.pagination.totalPages > 1 ? (
                        <div className="flex items-center justify-end gap-2 pt-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={resultsPage <= 1}
                            onClick={() => setResultsPage((p) => Math.max(1, p - 1))}
                          >
                            Prev
                          </Button>
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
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
                    <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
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

          {/* TAB 4: GRADING SCALES & DAILY PERFORMANCE */}
          {activeTab === 'scales' ? (
            <div className="space-y-3.5 sm:space-y-6">
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Grading Scales</CardTitle>
                    <CardDescription>Non-overlapping percentage bands per session (or Global when session is omitted).</CardDescription>
                  </div>
                  <Button size="sm" onClick={() => setScaleDialog({ mode: 'create' })}>
                    + Add Grade Band
                  </Button>
                </CardHeader>
                <ListControls
                  filters={
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={scaleFilters.academicSessionId}
                        onChange={(e) => setScaleFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                        className="h-9 w-44"
                        aria-label="Filter grading scales by session"
                      >
                        <option value="">All scopes</option>
                        {sessions.data.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                        ))}
                      </Select>
                      <Select
                        value={scaleFilters.isActive}
                        onChange={(e) => setScaleFilters((f) => ({ ...f, isActive: e.target.value }))}
                        className="h-9 w-36"
                        aria-label="Filter grading scales by active status"
                      >
                        <option value="">All states</option>
                        <option value="true">Active</option>
                        <option value="false">Inactive</option>
                      </Select>
                    </div>
                  }
                  page={gradingScales.page}
                  totalPages={gradingScales.totalPages}
                  total={gradingScales.total}
                  pageSize={gradingScales.pageSize}
                  onPageChange={gradingScales.setPage}
                  loading={gradingScales.loading}
                />
                <CardContent className="p-0">
                  {gradingScales.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={4} /></div>
                  ) : gradingScales.errorMsg ? (
                    <div className="p-4"><ErrorBanner title="Could not load grading scales" message={gradingScales.errorMsg} onRetry={gradingScales.reload} /></div>
                  ) : gradingScales.data.length === 0 ? (
                    <div className="p-4"><EmptyState title="No grading scales" description="Create grade bands (e.g., A+ 90–100%) to compute grades on report cards." /></div>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-full border-collapse text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-3">Scale Name</th>
                            <th className="px-4 py-3">Scope</th>
                            <th className="px-4 py-3">Grade</th>
                            <th className="px-4 py-3">Range (%)</th>
                            <th className="px-4 py-3">GP</th>
                            <th className="px-4 py-3">Pass?</th>
                            <th className="px-4 py-3">Effective</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {gradingScales.data.map((gs) => (
                            <tr key={gs.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                              <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{gs.name}</td>
                              <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                                {gs.academicSessionId ? (sessionMap.get(gs.academicSessionId) || gs.academicSessionId.slice(0, 8)) : 'Global'}
                              </td>
                              <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">{gs.gradeLabel}</td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                                {gs.minPercentage}% – {gs.maxPercentage}%
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                                {gs.gradePoint ?? '—'}
                              </td>
                              <td className="px-4 py-3">
                                <Badge variant={gs.isPassing ? 'success' : 'danger'}>{gs.isPassing ? 'PASS' : 'FAIL'}</Badge>
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{gs.effectiveFrom}</td>
                              <td className="px-4 py-3">
                                <Badge variant={gs.isActive ? 'success' : 'default'}>{gs.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>
                              </td>
                              <td className="px-4 py-3 text-right">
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
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Daily Performance &amp; Remarks</CardTitle>
                    <CardDescription>
                      Class tests, homework, classwork, and faculty remarks (`GET/POST /api/v1/performance/records`).
                    </CardDescription>
                  </div>
                  {hasTeacherProfile ? (
                    <Button size="sm" onClick={() => setPerfDialogOpen(true)}>
                      + Record Evaluation
                    </Button>
                  ) : (
                    <Badge variant="default">Teacher profile required to create</Badge>
                  )}
                </CardHeader>
                <ListControls
                  filters={
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={perfFilters.category}
                        onChange={(e) => setPerfFilters((f) => ({ ...f, category: e.target.value }))}
                        className="h-9 w-40"
                        aria-label="Filter performance records by category"
                      >
                        <option value="">All categories</option>
                        {PERFORMANCE_CATEGORIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </Select>
                      <Select
                        value={perfFilters.subjectId}
                        onChange={(e) => setPerfFilters((f) => ({ ...f, subjectId: e.target.value }))}
                        className="h-9 w-44"
                        aria-label="Filter performance records by subject"
                      >
                        <option value="">All subjects</option>
                        {subjects.data.map((sub) => (
                          <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>
                        ))}
                      </Select>
                    </div>
                  }
                  page={performanceRecords.page}
                  totalPages={performanceRecords.totalPages}
                  total={performanceRecords.total}
                  pageSize={performanceRecords.pageSize}
                  onPageChange={performanceRecords.setPage}
                  loading={performanceRecords.loading}
                />
                <CardContent className="p-0">
                  {performanceRecords.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={4} /></div>
                  ) : performanceRecords.errorMsg ? (
                    <div className="p-4"><ErrorBanner title="Could not load performance records" message={performanceRecords.errorMsg} onRetry={performanceRecords.reload} /></div>
                  ) : performanceRecords.data.length === 0 ? (
                    <div className="p-4"><EmptyState title="No daily performance records" description="Daily class tests, homework scores, and teacher remarks appear here." /></div>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-full border-collapse text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-3">Date</th>
                            <th className="px-4 py-3">Category</th>
                            <th className="px-4 py-3">Subject</th>
                            <th className="px-4 py-3">Enrollment</th>
                            <th className="px-4 py-3">Score</th>
                            <th className="px-4 py-3">Remarks</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {performanceRecords.data.map((pr) => (
                            <tr key={pr.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                              <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{pr.evaluationDate}</td>
                              <td className="px-4 py-3"><Badge variant="info">{pr.category}</Badge></td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                                {pr.subjectId ? subjectLabel(pr.subjectId) : 'General'}
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                                {pr.enrollmentId.slice(0, 8)}…
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                                {pr.marksObtained !== null && pr.marksObtained !== undefined
                                  ? `${pr.marksObtained}${pr.maxMarks ? ` / ${pr.maxMarks}` : ''}`
                                  : '—'}
                              </td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{pr.remarks}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}
        </div>

        {examDialog ? (
          <ExamFormDialog
            key={examDialog.item?.id || 'new-exam'}
            mode={examDialog.mode}
            item={examDialog.item}
            sessions={sessions.data}
            defaultSessionId={activeSession?.id || ''}
            onClose={() => setExamDialog(null)}
            onSaved={(saved) => {
              list.reload();
              totalExamsLookup.reload();
              publishedExamsLookup.reload();
              allExamsLookup.reload();
              showToast({
                variant: 'success',
                title: examDialog.mode === 'create' ? 'Examination created' : 'Examination updated',
                message: saved?.name,
              });
            }}
          />
        ) : null}

        {examSubjectDialog && selectedMarksExam ? (
          <ExamSubjectDialog
            key={examSubjectDialog.item?.id || 'new-exam-subject'}
            mode={examSubjectDialog.mode}
            item={examSubjectDialog.item}
            exam={selectedMarksExam}
            classes={classes.data}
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
              activeScalesLookup.reload();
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

function ExamFormDialog({ mode, item, sessions, defaultSessionId, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const [academicSessionId, setAcademicSessionId] = useState(item?.academicSessionId || defaultSessionId || sessions[0]?.id || '');
  const [name, setName] = useState(item?.name || '');
  const [examType, setExamType] = useState(item?.examType || 'UNIT_TEST');
  const [startDate, setStartDate] = useState(item?.startDate || '');
  const [endDate, setEndDate] = useState(item?.endDate || '');
  const [isPublished, setIsPublished] = useState(Boolean(item?.isPublished));
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const payload = isEdit
        ? { name: name.trim(), examType, startDate, endDate, isPublished }
        : { academicSessionId, name: name.trim(), examType, startDate, endDate, isPublished };
      const url = isEdit ? `/api/v1/examinations/${item.id}` : '/api/v1/examinations';
      const res = await submit(url, payload);
      onSaved(res?.data);
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog open onClose={onClose} title={isEdit ? 'Edit Examination' : 'Create Examination'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        {!isEdit ? (
          <div className="space-y-1.5">
            <Label htmlFor="ex-session">Academic Session</Label>
            <Select id="ex-session" value={academicSessionId} onChange={(e) => setAcademicSessionId(e.target.value)} required>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ex-name">Examination Name</Label>
            <Input id="ex-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Mid-Term Examination" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ex-type">Exam Type</Label>
            <Select id="ex-type" value={examType} onChange={(e) => setExamType(e.target.value)} required>
              {EXAM_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ex-start">Start Date</Label>
            <Input id="ex-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ex-end">End Date</Label>
            <Input id="ex-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={isPublished}
            onChange={(e) => setIsPublished(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          Publish results to Student &amp; Parent portals
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Examination'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function ExamSubjectDialog({ mode, item, exam, classes, subjects, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const [classId, setClassId] = useState(item?.classId || classes[0]?.id || '');
  const [subjectId, setSubjectId] = useState(item?.subjectId || '');
  const [examDate, setExamDate] = useState(item?.examDate || exam.startDate || '');
  const [maxMarks, setMaxMarks] = useState(item?.maxMarks !== undefined ? String(item.maxMarks) : '100');
  const [passingMarks, setPassingMarks] = useState(item?.passingMarks !== undefined ? String(item.passingMarks) : '35');
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  const mappedSubjects = useApiList(
    !isEdit && exam?.academicSessionId && classId
      ? `/api/v1/classes/${classId}/subjects?academicSessionId=${exam.academicSessionId}`
      : null
  );
  const subjectOptions =
    mappedSubjects.data.length > 0
      ? mappedSubjects.data.map((m) => ({ id: m.subjectId, label: `${m.subjectCode || ''} — ${m.subjectName || m.subjectId}` }))
      : subjects.map((s) => ({ id: s.id, label: `${s.code} — ${s.name}` }));
  const effectiveSubjectId = subjectId || subjectOptions[0]?.id || '';

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      if (isEdit) {
        await submit(`/api/v1/examinations/${exam.id}/subjects/${item.id}`, {
          examDate,
          maxMarks: Number(maxMarks),
          passingMarks: Number(passingMarks),
        });
      } else {
        await submit(`/api/v1/examinations/${exam.id}/subjects`, {
          classId,
          subjectId: effectiveSubjectId,
          examDate,
          maxMarks: Number(maxMarks),
          passingMarks: Number(passingMarks),
        });
      }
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
      title={isEdit ? 'Edit Exam Paper' : 'Add Exam Subject Paper'}
      description="Subject must be mapped to the class in Academics → Class Curriculum for this exam's session."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        {!isEdit ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="es-class">Class</Label>
              <Select
                id="es-class"
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setSubjectId('');
                }}
                required
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="es-subject">Subject {mappedSubjects.data.length === 0 ? '(Map in Curriculum)' : ''}</Label>
              <Select id="es-subject" value={effectiveSubjectId} onChange={(e) => setSubjectId(e.target.value)} required>
                {subjectOptions.map((o) => (
                  <option key={o.id} value={o.id}>{o.label}</option>
                ))}
              </Select>
            </div>
          </div>
        ) : null}
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="es-date">Exam Date</Label>
            <Input id="es-date" type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="es-max">Max Marks</Label>
            <Input id="es-max" type="number" step="0.5" min="1" value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="es-pass">Passing Marks</Label>
            <Input id="es-pass" type="number" step="0.5" min="0" value={passingMarks} onChange={(e) => setPassingMarks(e.target.value)} required />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || (!isEdit && (!classId || !effectiveSubjectId))}>
            {loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Paper'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function MarksEntryPanel({
  exam,
  examSubject,
  classLabel,
  subjectLabel,
  enrollments,
  students,
  existingMarks,
  loading,
  onSaved,
  onError,
}) {
  const markByEnrollment = useMemo(
    () => new Map(existingMarks.map((m) => [m.enrollmentId, m])),
    [existingMarks]
  );
  const studentById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const rows = useMemo(() => {
    return enrollments
      .map((enr) => {
        const stu = studentById.get(enr.studentId);
        const existing = markByEnrollment.get(enr.id) || null;
        return {
          enrollmentId: enr.id,
          rollNumber: enr.rollNumber ?? stu?.rollNumber ?? '—',
          fullName: stu?.fullName || enr.studentId,
          admissionNumber: stu?.admissionNumber || '',
          existing,
        };
      })
      .sort((a, b) =>
        String(a.rollNumber).localeCompare(String(b.rollNumber), undefined, { numeric: true }) ||
        a.fullName.localeCompare(b.fullName)
      );
  }, [enrollments, studentById, markByEnrollment]);

  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState('');
  const [savingAll, setSavingAll] = useState(false);

  function getDraft(row) {
    if (drafts[row.enrollmentId]) {
      return drafts[row.enrollmentId];
    }
    const existing = row.existing;
    if (existing) {
      return {
        isAbsent: Boolean(existing.isAbsent),
        marksObtained: existing.isAbsent
          ? ''
          : existing.marksObtained !== null && existing.marksObtained !== undefined
            ? String(existing.marksObtained)
            : '',
        remarks: existing.remarks || '',
        dirty: false,
      };
    }
    return {
      isAbsent: false,
      marksObtained: '',
      remarks: '',
      dirty: false,
    };
  }

  function updateDraft(row, patch) {
    setDrafts((prev) => ({
      ...prev,
      [row.enrollmentId]: { ...getDraft(row), ...patch, dirty: true },
    }));
  }

  async function saveSingleRow(row) {
    const draft = getDraft(row);
    const payload = {
      isAbsent: Boolean(draft.isAbsent),
      marksObtained: draft.isAbsent ? null : Number(draft.marksObtained),
      remarks: draft.remarks.trim() || null,
    };
    if (!draft.isAbsent && (draft.marksObtained === '' || !Number.isFinite(payload.marksObtained))) {
      onError(`Enter valid numeric marks for ${row.fullName} or check Absent.`);
      return false;
    }

    if (row.existing?.id) {
      await apiFetch(`/api/v1/exam-marks/${row.existing.id}`, {
        method: 'PATCH',
        body: payload,
      });
    } else {
      await apiFetch('/api/v1/exam-marks', {
        method: 'POST',
        body: {
          examSubjectId: examSubject.id,
          enrollmentId: row.enrollmentId,
          ...payload,
        },
      });
    }
    return true;
  }

  async function handleSaveRow(row) {
    setSavingId(row.enrollmentId);
    try {
      const ok = await saveSingleRow(row);
      if (ok) {
        setDrafts((prev) => {
          const next = { ...prev };
          delete next[row.enrollmentId];
          return next;
        });
        onSaved();
      }
    } catch (err) {
      onError(err?.message || `Unable to save mark for ${row.fullName}.`);
    } finally {
      setSavingId('');
    }
  }

  async function handleSaveAllDirty() {
    const dirtyRows = rows.filter((r) => getDraft(r).dirty);
    if (dirtyRows.length === 0) return;
    setSavingAll(true);
    const savedIds = [];
    try {
      for (const row of dirtyRows) {
        const ok = await saveSingleRow(row);
        if (!ok) {
          break;
        }
        savedIds.push(row.enrollmentId);
      }
      if (savedIds.length > 0) {
        setDrafts((prev) => {
          const next = { ...prev };
          for (const id of savedIds) delete next[id];
          return next;
        });
        onSaved();
      }
    } catch (err) {
      if (savedIds.length > 0) {
        setDrafts((prev) => {
          const next = { ...prev };
          for (const id of savedIds) delete next[id];
          return next;
        });
        onSaved();
      }
      onError(err?.message || 'Unable to save all modified marks.');
    } finally {
      setSavingAll(false);
    }
  }

  const dirtyCount = rows.filter((r) => getDraft(r).dirty).length;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>
            Marks Entry — {classLabel} · {subjectLabel}
          </CardTitle>
          <CardDescription>
            {exam.name} · Pass: {examSubject.passingMarks} / Max: {examSubject.maxMarks}
          </CardDescription>
        </div>
        <Button
          size="sm"
          disabled={dirtyCount === 0 || savingAll}
          onClick={handleSaveAllDirty}
        >
          {savingAll ? 'Saving All…' : `Save All Modified (${dirtyCount})`}
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <div className="p-4"><LoadingSkeleton rows={4} /></div>
        ) : rows.length === 0 ? (
          <div className="p-4"><EmptyState title="No enrolled students" description="No ACTIVE enrollments exist for this class and examination session." /></div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Roll</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Absent</th>
                  <th className="px-4 py-3">Marks (0–{examSubject.maxMarks})</th>
                  <th className="px-4 py-3">Remarks</th>
                  <th className="px-4 py-3">State</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {rows.map((row) => {
                  const d = getDraft(row);
                  return (
                    <tr key={row.enrollmentId}>
                      <td className="px-4 py-2 font-mono text-xs text-slate-600 dark:text-slate-400">{row.rollNumber}</td>
                      <td className="px-4 py-2">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{row.fullName}</div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{row.admissionNumber}</div>
                      </td>
                      <td className="px-4 py-2">
                        <input
                          type="checkbox"
                          checked={d.isAbsent}
                          aria-label={`Mark ${row.fullName} absent`}
                          onChange={(e) =>
                            updateDraft(row, {
                              isAbsent: e.target.checked,
                              marksObtained: e.target.checked ? '' : d.marksObtained,
                            })
                          }
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                      </td>
                      <td className="px-4 py-2">
                        <Input
                          type="number"
                          step="0.5"
                          min="0"
                          max={examSubject.maxMarks}
                          disabled={d.isAbsent}
                          value={d.isAbsent ? '' : d.marksObtained}
                          onChange={(e) => updateDraft(row, { marksObtained: e.target.value })}
                          placeholder={d.isAbsent ? 'AB' : 'Marks'}
                          aria-label={`Marks obtained for ${row.fullName}`}
                          className="h-8 w-28 text-xs"
                        />
                      </td>
                      <td className="px-4 py-2">
                        <Input
                          value={d.remarks}
                          onChange={(e) => updateDraft(row, { remarks: e.target.value })}
                          maxLength={500}
                          placeholder="Optional note…"
                          aria-label={`Remarks for ${row.fullName}`}
                          className="h-8 min-w-[140px] text-xs"
                        />
                      </td>
                      <td className="px-4 py-2">
                        {d.dirty ? (
                          <Badge variant="warning">Modified</Badge>
                        ) : row.existing ? (
                          <Badge variant="success">Saved</Badge>
                        ) : (
                          <Badge variant="default">Unentered</Badge>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={savingId === row.enrollmentId || savingAll}
                          onClick={() => handleSaveRow(row)}
                        >
                          {savingId === row.enrollmentId ? 'Saving…' : 'Save'}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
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
    <Dialog open onClose={onClose} title={isEdit ? 'Edit Grading Band' : 'Add Grading Band'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="gs-name">Scale Name</Label>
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
            <Label htmlFor="gs-label">Grade Label</Label>
            <Input id="gs-label" value={gradeLabel} onChange={(e) => setGradeLabel(e.target.value)} required placeholder="A+" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gs-gp">Grade Point (optional)</Label>
            <Input id="gs-gp" type="number" step="0.1" min="0" value={gradePoint} onChange={(e) => setGradePoint(e.target.value)} placeholder="10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gs-min">Min %</Label>
            <Input id="gs-min" type="number" step="0.01" min="0" max="100" value={minPercentage} onChange={(e) => setMinPercentage(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gs-max">Max %</Label>
            <Input id="gs-max" type="number" step="0.01" min="0" max="100" value={maxPercentage} onChange={(e) => setMaxPercentage(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gs-eff">Effective From</Label>
            <Input id="gs-eff" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} required />
          </div>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={isPassing}
              onChange={(e) => setIsPassing(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            Counts as Passing
          </label>
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            Active
          </label>
        </div>
        <div className="flex justify-end gap-2 pt-2">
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
    <Dialog open onClose={onClose} title="Record Daily Performance" description="Record daily class test score, homework, or remarks.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pr-session">Session</Label>
            <Select id="pr-session" value={academicSessionId} onChange={(e) => { setAcademicSessionId(e.target.value); setEnrollmentId(''); }}>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pr-class">Class</Label>
            <Select id="pr-class" value={classId} onChange={(e) => { setClassId(e.target.value); setEnrollmentId(''); }}>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="pr-enr">Student</Label>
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
          <div className="space-y-1.5">
            <Label htmlFor="pr-cat">Category</Label>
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
            <Label htmlFor="pr-date">Date</Label>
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
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pr-rem">Remarks</Label>
          <Input id="pr-rem" value={remarks} onChange={(e) => setRemarks(e.target.value)} required maxLength={1000} placeholder="Evaluation feedback…" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !effectiveEnrollmentId || !remarks.trim()}>
            {loading ? 'Saving…' : 'Record Evaluation'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
