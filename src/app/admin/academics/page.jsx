'use client';

import { useMemo, useState } from 'react';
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
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const TABS = [
  { id: 'sessions', label: 'Academic Sessions' },
  { id: 'classes', label: 'Classes' },
  { id: 'subjects', label: 'Subjects' },
  { id: 'curriculum', label: 'Class Curriculum' },
];

export default function AdminAcademicsPage() {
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

  const [activeTab, setActiveTab] = useState('sessions');
  const { toast, showToast, clearToast } = useToastState();

  const [sessionFilters, setSessionFilters] = useState({ isActive: '' });
  const sessions = usePaginatedList(isAuthorized ? '/api/v1/academic-sessions' : null, {
    pageSize: 25,
    filters: sessionFilters,
  });
  const activeSessionLookup = useApiList(
    isAuthorized ? '/api/v1/academic-sessions?isActive=true&pageSize=1' : null
  );
  const allSessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);

  const [classFilters, setClassFilters] = useState({ gradeLevel: '' });
  const classes = usePaginatedList(isAuthorized ? '/api/v1/classes' : null, {
    search: true,
    pageSize: 25,
    filters: classFilters,
  });
  const allClasses = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);

  const subjects = usePaginatedList(isAuthorized ? '/api/v1/subjects' : null, {
    search: true,
    pageSize: 25,
  });
  const allSubjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);
  const allTeachers = useApiList(isAuthorized ? '/api/v1/teachers?pageSize=100' : null);

  // Dialog states
  const [sessionDialog, setSessionDialog] = useState(null); // { mode: 'create' | 'edit', item? }
  const [classDialog, setClassDialog] = useState(null); // { mode: 'create' | 'edit', item? }
  const [subjectDialog, setSubjectDialog] = useState(null); // { mode: 'create' | 'edit', item? }
  const [activatingId, setActivatingId] = useState('');

  // Curriculum mapping state
  const activeSessionId = activeSessionLookup.data[0]?.id || allSessions.data[0]?.id || '';
  const [selectedCurriculumSessionId, setSelectedCurriculumSessionId] = useState('');
  const [selectedCurriculumClassId, setSelectedCurriculumClassId] = useState('');
  const [subjectToAssign, setSubjectToAssign] = useState('');
  const [teacherSelections, setTeacherSelections] = useState({});
  const [editingTeacherSubject, setEditingTeacherSubject] = useState(null);
  const [teacherBusySubject, setTeacherBusySubject] = useState('');
  const [removingAssignmentId, setRemovingAssignmentId] = useState('');
  const [createNewSubject, setCreateNewSubject] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectCode, setNewSubjectCode] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);
  const [removingKey, setRemovingKey] = useState('');
  const [curriculumError, setCurriculumError] = useState('');

  const effectiveCurriculumSessionId = selectedCurriculumSessionId || activeSessionId;
  const effectiveCurriculumClassId = selectedCurriculumClassId || allClasses.data[0]?.id || '';

  const classSubjectsUrl =
    isAuthorized && effectiveCurriculumClassId
      ? `/api/v1/classes/${effectiveCurriculumClassId}/subjects${
          effectiveCurriculumSessionId
            ? `?academicSessionId=${encodeURIComponent(effectiveCurriculumSessionId)}`
            : ''
        }`
      : null;
  const classSubjects = useApiList(classSubjectsUrl);

  const curriculumAssignmentsUrl =
    isAuthorized && effectiveCurriculumClassId && effectiveCurriculumSessionId
      ? `/api/v1/teacher-assignments?academicSessionId=${encodeURIComponent(
          effectiveCurriculumSessionId
        )}&classId=${encodeURIComponent(effectiveCurriculumClassId)}&pageSize=100`
      : null;
  const curriculumAssignments = useApiList(curriculumAssignmentsUrl);

  const teacherNameById = useMemo(() => {
    const map = new Map();
    for (const t of allTeachers.data || []) {
      map.set(t.id, t.fullName);
    }
    return map;
  }, [allTeachers.data]);

  const assignmentsBySubjectId = useMemo(() => {
    const map = new Map();
    for (const a of curriculumAssignments.data || []) {
      if (!a?.subjectId) continue;
      const list = map.get(a.subjectId) || [];
      list.push(a);
      map.set(a.subjectId, list);
    }
    return map;
  }, [curriculumAssignments.data]);

  async function handleActivateSession(sessionItem) {
    if (!sessionItem?.id || sessionItem.isActive) return;
    setActivatingId(sessionItem.id);
    try {
      await apiFetch(`/api/v1/academic-sessions/${sessionItem.id}`, {
        method: 'PATCH',
        body: { isActive: true },
      });
      sessions.reload();
      activeSessionLookup.reload();
      allSessions.reload();
      showToast({
        variant: 'success',
        title: 'Active session updated',
        message: `${sessionItem.name} is now the active academic session.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Failed to activate session',
        message: err?.message || 'Unable to activate academic session.',
      });
    } finally {
      setActivatingId('');
    }
  }

  async function handleAssignClassSubject(event) {
    event.preventDefault();
    setCurriculumError('');
    setAssignBusy(true);
    try {
      let subjectId = subjectToAssign;
      if (createNewSubject) {
        if (!newSubjectName.trim() || !newSubjectCode.trim()) {
          setCurriculumError('Subject name and code are required.');
          setAssignBusy(false);
          return;
        }
        const res = await apiFetch('/api/v1/subjects', {
          method: 'POST',
          body: { name: newSubjectName.trim(), code: newSubjectCode.trim() },
        });
        subjectId = res?.data?.id;
        if (!subjectId) throw new Error('Subject creation failed.');
        allSubjects.reload();
        subjects.reload();
      }
      if (!effectiveCurriculumClassId || !effectiveCurriculumSessionId || !subjectId) {
        setCurriculumError('Select or create a subject.');
        setAssignBusy(false);
        return;
      }
      await apiFetch(`/api/v1/classes/${effectiveCurriculumClassId}/subjects`, {
        method: 'POST',
        body: {
          academicSessionId: effectiveCurriculumSessionId,
          subjectId,
        },
      });
      setSubjectToAssign('');
      setNewSubjectName('');
      setNewSubjectCode('');
      setCreateNewSubject(false);
      classSubjects.reload();
      showToast({
        variant: 'success',
        title: 'Subject mapped',
        message: 'Subject assigned to the selected class and session.',
      });
    } catch (err) {
      setCurriculumError(err?.message || 'Unable to assign subject.');
    } finally {
      setAssignBusy(false);
    }
  }

  async function handleAssignTeacherToSubject(subjectId, existingAssignment = null) {
    const selectedTeacherId = teacherSelections[subjectId] || '';
    if (!effectiveCurriculumClassId || !effectiveCurriculumSessionId || !subjectId || !selectedTeacherId) return;
    if (existingAssignment && existingAssignment.teacherProfileId === selectedTeacherId) {
      setEditingTeacherSubject(null);
      return;
    }
    setCurriculumError('');
    setTeacherBusySubject(subjectId);
    try {
      if (existingAssignment?.id) {
        await apiFetch(`/api/v1/teacher-assignments/${existingAssignment.id}`, {
          method: 'DELETE',
        });
      }
      await apiFetch('/api/v1/teacher-assignments', {
        method: 'POST',
        body: {
          academicSessionId: effectiveCurriculumSessionId,
          classId: effectiveCurriculumClassId,
          subjectId,
          teacherProfileId: selectedTeacherId,
          responsibilityCategory: existingAssignment?.responsibilityCategory || 'REGULAR_TEACHER',
        },
      });
      curriculumAssignments.reload();
      setEditingTeacherSubject(null);
      setTeacherSelections((prev) => {
        const next = { ...prev };
        delete next[subjectId];
        return next;
      });
      showToast({
        variant: 'success',
        title: existingAssignment ? 'Teacher updated' : 'Teacher assigned',
        message: 'Subject teacher assignment saved.',
      });
    } catch (err) {
      setCurriculumError(err?.message || 'Unable to assign teacher.');
    } finally {
      setTeacherBusySubject('');
    }
  }

  async function handleRemoveTeacherAssignment(assignment, subjectName) {
    if (!assignment?.id) return;
    setCurriculumError('');
    setRemovingAssignmentId(assignment.id);
    try {
      await apiFetch(`/api/v1/teacher-assignments/${assignment.id}`, {
        method: 'DELETE',
      });
      curriculumAssignments.reload();
      showToast({
        variant: 'success',
        title: 'Teacher removed',
        message: `Removed teacher from ${subjectName || 'subject'}.`,
      });
    } catch (err) {
      setCurriculumError(err?.message || 'Unable to remove teacher assignment.');
    } finally {
      setRemovingAssignmentId('');
    }
  }
  async function handleRemoveClassSubject(mapping) {
    if (!mapping?.classId || !mapping?.subjectId || !mapping?.academicSessionId) return;
    setCurriculumError('');
    setRemovingKey(mapping.id);
    try {
      await apiFetch(
        `/api/v1/classes/${mapping.classId}/subjects/${mapping.subjectId}?academicSessionId=${encodeURIComponent(
          mapping.academicSessionId
        )}`,
        { method: 'DELETE' }
      );
      classSubjects.reload();
      showToast({
        variant: 'success',
        title: 'Subject removed',
        message: `${mapping.subjectName || 'Subject'} removed from class curriculum.`,
      });
    } catch (err) {
      setCurriculumError(err?.message || 'Unable to remove subject from class.');
    } finally {
      setRemovingKey('');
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
  const activeSessionName = activeSessionLookup.data[0]?.name ?? 'None';
  const statsLoading = sessions.loading || classes.loading || subjects.loading || activeSessionLookup.loading;

  const mappedSubjectIds = new Set(classSubjects.data.map((m) => m.subjectId));
  const availableSubjectsToAssign = allSubjects.data.filter((s) => !mappedSubjectIds.has(s.id));

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Academics"
      activePath="/admin/academics"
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
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <SectionHeader className="hidden sm:flex"
            title="Academics"
            description="Configure academic sessions, classes, master subjects, and session-scoped class curriculum."
          />

          {toast ? (
            <ToastBanner
              variant={toast.variant}
              title={toast.title}
              message={toast.message}
              onDismiss={clearToast}
            />
          ) : null}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
            <StatCard title="Active Session" value={statsLoading ? '—' : activeSessionName} subtitle="Current enrollment term" />
            <StatCard title="Sessions" value={statsLoading ? '—' : sessions.total} subtitle="Academic years" />
            <StatCard title="Classes" value={statsLoading ? '—' : classes.total} subtitle="Grades & sections" />
            <StatCard title="Subjects" value={statsLoading ? '—' : subjects.total} subtitle="Master catalog" />
          </div>

          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 dark:border-slate-800" role="tablist" aria-label="Academics sections">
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

          {activeTab === 'sessions' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Academic Sessions</CardTitle>
                  <CardDescription>Only one session can be active at a time (`YYYY-YYYY`).</CardDescription>
                </div>
                <Button onClick={() => setSessionDialog({ mode: 'create' })} size="sm">
                  + New Session
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <Select
                    value={sessionFilters.isActive}
                    onChange={(e) => setSessionFilters({ isActive: e.target.value })}
                    className="h-9 w-full sm:w-44"
                    aria-label="Filter by session active state"
                  >
                    <option value="">All sessions</option>
                    <option value="true">Active only</option>
                    <option value="false">Inactive only</option>
                  </Select>
                }
                page={sessions.page}
                totalPages={sessions.totalPages}
                total={sessions.total}
                pageSize={sessions.pageSize}
                onPageChange={sessions.setPage}
                loading={sessions.loading}
                showPagination={false}
              />
              <CardContent className="space-y-3 px-3.5 py-3 sm:px-5 sm:py-4">
                {sessions.loading ? (
                  <LoadingSkeleton rows={3} />
                ) : sessions.errorMsg ? (
                  <ErrorBanner title="Could not load sessions" message={sessions.errorMsg} onRetry={sessions.reload} />
                ) : sessions.data.length === 0 ? (
                  <EmptyState variant="plain" title="No sessions" description="Create your first academic session to begin admissions." />
                ) : (
                  sessions.data.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3 sm:flex-row sm:items-center dark:border-slate-700"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{s.name}</p>
                          <Badge variant={s.isActive ? 'success' : 'default'}>
                            {s.isActive ? 'ACTIVE' : 'INACTIVE'}
                          </Badge>
                        </div>
                        <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                          {s.startDate} → {s.endDate}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {!s.isActive ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={activatingId === s.id}
                            onClick={() => handleActivateSession(s)}
                          >
                            {activatingId === s.id ? 'Activating…' : 'Activate'}
                          </Button>
                        ) : null}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSessionDialog({ mode: 'edit', item: s })}
                        >
                          Edit
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
              <div className="border-t border-slate-100 px-4 py-3 lg:px-5 dark:border-slate-700">
                <ListPagination
                  page={sessions.page}
                  totalPages={sessions.totalPages}
                  total={sessions.total}
                  pageSize={sessions.pageSize}
                  onPageChange={sessions.setPage}
                  loading={sessions.loading}
                />
              </div>
            </Card>
          ) : null}

          {activeTab === 'classes' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Classes</CardTitle>
                  <CardDescription>Grade levels, sections, and direct links to curriculum mapping.</CardDescription>
                </div>
                <Button onClick={() => setClassDialog({ mode: 'create' })} size="sm">
                  + New Class
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    value={classFilters.gradeLevel}
                    onChange={(e) => setClassFilters({ gradeLevel: e.target.value })}
                    placeholder="Grade level…"
                    aria-label="Filter by grade level"
                    className="h-9 w-full sm:w-36"
                  />
                }
                searchInput={classes.searchInput}
                onSearchChange={classes.setSearchInput}
                searchPlaceholder="Search class or section…"
                page={classes.page}
                totalPages={classes.totalPages}
                total={classes.total}
                pageSize={classes.pageSize}
                onPageChange={classes.setPage}
                loading={classes.loading}
                showPagination={false}
              />
              <CardContent className="p-0">
                {classes.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : classes.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load classes" message={classes.errorMsg} onRetry={classes.reload} /></div>
                ) : classes.data.length === 0 ? (
                  <div className="p-4"><EmptyState variant="plain" title="No classes" description="Create classes and sections for student enrollments." /></div>
                ) : (
                  <Table variant="plain">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent dark:hover:bg-transparent">
                        <TableHead>Class</TableHead>
                        <TableHead>Grade</TableHead>
                        <TableHead>Section</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {classes.data.map((c) => (
                        <TableRow key={c.id}>
                          <TableCell className="font-medium text-slate-900 dark:text-slate-100">{c.name}</TableCell>
                          <TableCell className="tabular-nums">{c.gradeLevel}</TableCell>
                          <TableCell>{c.section || '—'}</TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setSelectedCurriculumClassId(c.id);
                                  setActiveTab('curriculum');
                                }}
                              >
                                Curriculum
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setClassDialog({ mode: 'edit', item: c })}
                              >
                                Edit
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
              <div className="border-t border-slate-100 px-4 py-3 lg:px-5 dark:border-slate-700">
                <ListPagination
                  page={classes.page}
                  totalPages={classes.totalPages}
                  total={classes.total}
                  pageSize={classes.pageSize}
                  onPageChange={classes.setPage}
                  loading={classes.loading}
                />
              </div>
            </Card>
          ) : null}

          {activeTab === 'subjects' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Master Subjects</CardTitle>
                  <CardDescription>Curriculum subjects available for class mapping, attendance, exams, and timetable.</CardDescription>
                </div>
                <Button onClick={() => setSubjectDialog({ mode: 'create' })} size="sm">
                  + New Subject
                </Button>
              </CardHeader>
              <ListControls
                searchInput={subjects.searchInput}
                onSearchChange={subjects.setSearchInput}
                searchPlaceholder="Search by subject code or name…"
                page={subjects.page}
                totalPages={subjects.totalPages}
                total={subjects.total}
                pageSize={subjects.pageSize}
                onPageChange={subjects.setPage}
                loading={subjects.loading}
                showPagination={false}
              />
              <CardContent className="p-0">
                {subjects.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : subjects.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load subjects" message={subjects.errorMsg} onRetry={subjects.reload} /></div>
                ) : subjects.data.length === 0 ? (
                  <div className="p-4"><EmptyState variant="plain" title="No subjects" description="Create master subjects to map them to classes." /></div>
                ) : (
                  <Table variant="plain">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent dark:hover:bg-transparent">
                        <TableHead>Code</TableHead>
                        <TableHead>Name</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {subjects.data.map((sub) => (
                        <TableRow key={sub.id}>
                          <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">{sub.code}</TableCell>
                          <TableCell className="font-medium text-slate-900 dark:text-slate-100">{sub.name}</TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSubjectDialog({ mode: 'edit', item: sub })}
                            >
                              Edit
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
              <div className="border-t border-slate-100 px-4 py-3 lg:px-5 dark:border-slate-700">
                <ListPagination
                  page={subjects.page}
                  totalPages={subjects.totalPages}
                  total={subjects.total}
                  pageSize={subjects.pageSize}
                  onPageChange={subjects.setPage}
                  loading={subjects.loading}
                />
              </div>
            </Card>
          ) : null}

          {activeTab === 'curriculum' ? (
            <Card>
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Class Curriculum Mapping</CardTitle>
                <CardDescription>
                  Map subjects to a class for a specific academic session (required for period attendance, exam papers, and timetable slots).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 px-3.5 py-3 sm:space-y-5 sm:px-5 sm:py-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="curr-session">Academic Session</Label>
                    <Select
                      id="curr-session"
                      value={effectiveCurriculumSessionId}
                      onChange={(e) => {
                        setSelectedCurriculumSessionId(e.target.value);
                        setCurriculumError('');
                      }}
                    >
                      {allSessions.data.length === 0 ? <option value="">No sessions</option> : null}
                      {allSessions.data.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}{s.isActive ? ' (Active)' : ''}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="curr-class">Class</Label>
                    <Select
                      id="curr-class"
                      value={effectiveCurriculumClassId}
                      onChange={(e) => {
                        setSelectedCurriculumClassId(e.target.value);
                        setCurriculumError('');
                      }}
                    >
                      {allClasses.data.length === 0 ? <option value="">No classes</option> : null}
                      {allClasses.data.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}{c.section ? ` - ${c.section}` : ''} (Grade {c.gradeLevel})
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {curriculumError ? (
                  <ErrorBanner title="Curriculum mapping error" message={curriculumError} />
                ) : null}

                {effectiveCurriculumSessionId && effectiveCurriculumClassId ? (
                  <form
                    onSubmit={handleAssignClassSubject}
                    className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-end dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="flex-1 space-y-1.5">
                      <Label htmlFor="curr-add-subject">Add Subject to Class</Label>
                      <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400">
                        <input
                          type="checkbox"
                          checked={createNewSubject}
                          onChange={(e) => setCreateNewSubject(e.target.checked)}
                          className="h-3.5 w-3.5"
                        />
                        Create new subject
                      </label>
                      {createNewSubject ? (
                        <div className="flex gap-2">
                          <Input
                            placeholder="Subject name"
                            value={newSubjectName}
                            onChange={(e) => setNewSubjectName(e.target.value)}
                            required
                          />
                          <Input
                            placeholder="Code"
                            value={newSubjectCode}
                            onChange={(e) => setNewSubjectCode(e.target.value)}
                            required
                            className="w-28"
                          />
                        </div>
                      ) : (
                        <Select
                          id="curr-add-subject"
                          value={subjectToAssign}
                          onChange={(e) => setSubjectToAssign(e.target.value)}
                        >
                          <option value="">
                            {availableSubjectsToAssign.length === 0
                              ? 'All master subjects already mapped'
                              : 'Select a subject…'}
                          </option>
                          {availableSubjectsToAssign.map((sub) => (
                            <option key={sub.id} value={sub.id}>
                              {sub.code} — {sub.name}
                            </option>
                          ))}
                        </Select>
                      )}
                    </div>
                    <Button
                      type="submit"
                      disabled={
                        assignBusy ||
                        (createNewSubject
                          ? !newSubjectName.trim() || !newSubjectCode.trim()
                          : !subjectToAssign)
                      }
                      className="shrink-0"
                    >
                      {assignBusy ? 'Assigning…' : 'Assign Subject'}
                    </Button>
                  </form>
                ) : null}

                {!effectiveCurriculumClassId || !effectiveCurriculumSessionId ? (
                  <EmptyState
                    variant="plain"
                    title="Select session and class"
                    description="Create at least one academic session and class first to configure curriculum subjects."
                  />
                ) : classSubjects.loading ? (
                  <LoadingSkeleton rows={3} />
                ) : classSubjects.errorMsg ? (
                  <ErrorBanner
                    title="Could not load class subjects"
                    message={classSubjects.errorMsg}
                    onRetry={classSubjects.reload}
                  />
                ) : classSubjects.data.length === 0 ? (
                  <EmptyState
                    variant="plain"
                    title="No subjects mapped"
                    description="Assign master subjects above to enable period attendance, exams, and timetable slots for this class."
                  />
                ) : (
                  <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent dark:hover:bg-transparent">
                          <TableHead>Code</TableHead>
                          <TableHead>Subject</TableHead>
                          <TableHead>Session</TableHead>
                          <TableHead>Assigned Teacher</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {classSubjects.data.map((m) => {
                          const subjectAssignments = assignmentsBySubjectId.get(m.subjectId) || [];
                          const primaryAssignment = subjectAssignments[0] || null;
                          const isEditingTeacher = editingTeacherSubject === m.subjectId;
                          const selectedTeacherId =
                            teacherSelections[m.subjectId] ?? primaryAssignment?.teacherProfileId ?? '';
                          const busy = teacherBusySubject === m.subjectId;

                          return (
                            <TableRow key={m.id}>
                              <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">
                                {m.subjectCode || '—'}
                              </TableCell>
                              <TableCell className="font-medium text-slate-900 dark:text-slate-100">
                                {m.subjectName || m.subjectId}
                              </TableCell>
                              <TableCell className="text-slate-600 dark:text-slate-400">
                                {m.academicSessionName || m.academicSessionId}
                              </TableCell>
                              <TableCell className="text-slate-600 dark:text-slate-400">
                                {primaryAssignment && !isEditingTeacher ? (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {subjectAssignments.length > 1 ? (
                                      subjectAssignments.map((a) => {
                                        const teacherLabel =
                                          a.teacherName ||
                                          teacherNameById.get(a.teacherProfileId) ||
                                          a.teacherProfileId;
                                        const isRemovingThis = removingAssignmentId === a.id;
                                        return (
                                          <span
                                            key={a.id}
                                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                          >
                                            <span>{teacherLabel}</span>
                                            <button
                                              type="button"
                                              disabled={isRemovingThis}
                                              onClick={() =>
                                                handleRemoveTeacherAssignment(
                                                  a,
                                                  m.subjectName || m.subjectId
                                                )
                                              }
                                              aria-label={`Remove ${teacherLabel} from ${m.subjectName || m.subjectId}`}
                                              title={`Remove ${teacherLabel}`}
                                              className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 disabled:opacity-50 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                                            >
                                              ×
                                            </button>
                                          </span>
                                        );
                                      })
                                    ) : (
                                      <span className="font-medium text-slate-800 dark:text-slate-200">
                                        {primaryAssignment.teacherName ||
                                          teacherNameById.get(primaryAssignment.teacherProfileId) ||
                                          primaryAssignment.teacherProfileId}
                                      </span>
                                    )}
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => {
                                        setTeacherSelections((prev) => ({
                                          ...prev,
                                          [m.subjectId]: primaryAssignment.teacherProfileId,
                                        }));
                                        setEditingTeacherSubject(m.subjectId);
                                      }}
                                    >
                                      Edit
                                    </Button>
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Select
                                      className="h-8 w-44"
                                      value={selectedTeacherId}
                                      onChange={(e) =>
                                        setTeacherSelections((prev) => ({
                                          ...prev,
                                          [m.subjectId]: e.target.value,
                                        }))
                                      }
                                      aria-label={`Select teacher for ${m.subjectName || m.subjectId}`}
                                    >
                                      <option value="">Select teacher…</option>
                                      {(allTeachers.data || []).map((t) => (
                                        <option key={t.id} value={t.id}>
                                          {t.fullName}
                                        </option>
                                      ))}
                                    </Select>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={busy || !selectedTeacherId}
                                      onClick={() =>
                                        handleAssignTeacherToSubject(
                                          m.subjectId,
                                          isEditingTeacher ? primaryAssignment : null
                                        )
                                      }
                                    >
                                      {busy ? 'Saving…' : isEditingTeacher ? 'Save' : 'Assign'}
                                    </Button>
                                    {isEditingTeacher ? (
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        disabled={busy}
                                        onClick={() => setEditingTeacherSubject(null)}
                                      >
                                        Cancel
                                      </Button>
                                    ) : null}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  disabled={removingKey === m.id}
                                  onClick={() => handleRemoveClassSubject(m)}
                                >
                                  {removingKey === m.id ? 'Removing…' : 'Remove'}
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>

        {sessionDialog ? (
          <SessionFormDialog
            key={sessionDialog.item?.id || 'new-session'}
            mode={sessionDialog.mode}
            item={sessionDialog.item}
            onClose={() => setSessionDialog(null)}
            onSaved={(saved) => {
              sessions.reload();
              activeSessionLookup.reload();
              allSessions.reload();
              showToast({
                variant: 'success',
                title: sessionDialog.mode === 'create' ? 'Session created' : 'Session updated',
                message: saved?.name ? `${saved.name} saved.` : undefined,
              });
            }}
          />
        ) : null}

        {classDialog ? (
          <ClassFormDialog
            key={classDialog.item?.id || 'new-class'}
            mode={classDialog.mode}
            item={classDialog.item}
            onClose={() => setClassDialog(null)}
            onSaved={(saved) => {
              classes.reload();
              allClasses.reload();
              showToast({
                variant: 'success',
                title: classDialog.mode === 'create' ? 'Class created' : 'Class updated',
                message: saved?.name ? `${saved.name} saved.` : undefined,
              });
            }}
          />
        ) : null}

        {subjectDialog ? (
          <SubjectFormDialog
            key={subjectDialog.item?.id || 'new-subject'}
            mode={subjectDialog.mode}
            item={subjectDialog.item}
            onClose={() => setSubjectDialog(null)}
            onSaved={(saved) => {
              subjects.reload();
              allSubjects.reload();
              classSubjects.reload();
              showToast({
                variant: 'success',
                title: subjectDialog.mode === 'create' ? 'Subject created' : 'Subject updated',
                message: saved?.name ? `${saved.code} — ${saved.name} saved.` : undefined,
              });
            }}
          />
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}

function SessionFormDialog({ mode, item, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const [name, setName] = useState(item?.name || '');
  const [startDate, setStartDate] = useState(item?.startDate || '');
  const [endDate, setEndDate] = useState(item?.endDate || '');
  const [isActive, setIsActive] = useState(Boolean(item?.isActive));
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const payload = {
        name: name.trim(),
        startDate,
        endDate,
        isActive,
      };
      const url = isEdit ? `/api/v1/academic-sessions/${item.id}` : '/api/v1/academic-sessions';
      const res = await submit(url, payload);
      onSaved(res?.data);
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Edit Academic Session' : 'Create Academic Session'}
      description="Use annual YYYY-YYYY naming (e.g., 2026-2027). Marking active deactivates other sessions."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="space-y-1.5">
          <Label htmlFor="ses-name">Session Name</Label>
          <Input id="ses-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="2026-2027" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ses-start">Start Date</Label>
            <Input id="ses-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ses-end">End Date</Label>
            <Input id="ses-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          Set as active academic session
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Session'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function ClassFormDialog({ mode, item, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const [name, setName] = useState(item?.name || '');
  const [gradeLevel, setGradeLevel] = useState(item?.gradeLevel !== undefined ? String(item.gradeLevel) : '');
  const [section, setSection] = useState(item?.section || '');
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const payload = {
        name: name.trim(),
        gradeLevel: Number.parseInt(gradeLevel, 10),
        section: section.trim() || null,
      };
      const url = isEdit ? `/api/v1/classes/${item.id}` : '/api/v1/classes';
      const res = await submit(url, payload);
      onSaved(res?.data);
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Edit Class' : 'Create Class'}
      description="Configure class name, numeric grade level, and optional section."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="space-y-1.5">
          <Label htmlFor="cls-name">Class Name</Label>
          <Input id="cls-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Class 10" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cls-grade">Grade Level (1–100)</Label>
            <Input
              id="cls-grade"
              type="number"
              min={1}
              max={100}
              value={gradeLevel}
              onChange={(e) => setGradeLevel(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cls-sec">Section (optional)</Label>
            <Input id="cls-sec" value={section} onChange={(e) => setSection(e.target.value)} placeholder="A" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Class'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function SubjectFormDialog({ mode, item, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const [name, setName] = useState(item?.name || '');
  const [code, setCode] = useState(item?.code || '');
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const payload = {
        name: name.trim(),
        code: code.trim().toUpperCase(),
      };
      const url = isEdit ? `/api/v1/subjects/${item.id}` : '/api/v1/subjects';
      const res = await submit(url, payload);
      onSaved(res?.data);
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Edit Subject' : 'Create Subject'}
      description="Subject code is normalized to uppercase."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sub-code">Subject Code</Label>
            <Input id="sub-code" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="MATH-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sub-name">Subject Name</Label>
            <Input id="sub-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Mathematics" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Subject'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
