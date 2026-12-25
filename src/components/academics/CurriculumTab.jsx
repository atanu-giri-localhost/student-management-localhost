'use client';

import Link from 'next/link';
import { lazy, Suspense, useId, useMemo, useState } from 'react';
import { formatClassDisplayName, summarizeClassAssignments } from '@/components/academics/academics-helpers';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiFetch } from '@/lib/http/api-client';
import { cn } from '@/lib/utils';

const LazyAddSubjectsDialog = lazy(() =>
  import('@/components/academics/AddSubjectsDialog').then((m) => ({ default: m.AddSubjectsDialog }))
);
const LazySubjectsCatalogDialog = lazy(() =>
  import('@/components/academics/SubjectsCatalogDialog').then((m) => ({ default: m.SubjectsCatalogDialog }))
);

const DEFAULT_ROLE = 'REGULAR_TEACHER';
const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function readSubjectCount(countMap, classId) {
  if (!countMap || !classId) return null;
  const val = typeof countMap.get === 'function' ? countMap.get(classId) : countMap[classId];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

/**
 * Master-Detail workspace for Class Subjects & Teachers.
 * Desktop uses a left class rail for 1-click switching; mobile uses compact selects.
 *
 * @param {{
 *   sessionsList?: Array<{ id: string, name: string, isActive?: boolean }>,
 *   classesList?: Array<{ id: string, name: string, gradeLevel: number, section?: string | null }>,
 *   subjectsList?: Array<{ id: string, name: string, code: string }>,
 *   teachersList?: Array<{ id: string, fullName: string, employmentStatus?: string }>,
 *   teachersLoading?: boolean,
 *   selectedSessionId?: string,
 *   onSelectSessionId?: (id: string) => void,
 *   selectedClassId?: string,
 *   onSelectClassId?: (id: string) => void,
 *   classSubjectCountByClassId?: Map<string, number> | Record<string, number> | null,
 *   classSubjects?: { data: Array<object>, loading: boolean, isRefreshing?: boolean, errorMsg: string, reload: () => void },
 *   curriculumAssignments?: { data: Array<object>, loading: boolean, isRefreshing?: boolean, errorMsg: string, reload: () => void },
 *   onSubjectsChanged?: () => void,
 *   onGoToStep?: (tab: 'sessions' | 'classes' | 'curriculum') => void,
 *   showToast?: (toast: { variant?: 'success' | 'error' | 'warning' | 'info', title: string, message?: string }) => void,
 * }} props
 */
export function CurriculumTab({
  sessionsList = [],
  classesList = [],
  subjectsList = [],
  teachersList = [],
  teachersLoading = false,
  selectedSessionId = '',
  onSelectSessionId,
  selectedClassId = '',
  onSelectClassId,
  classSubjectCountByClassId = null,
  classSubjects,
  curriculumAssignments,
  onSubjectsChanged,
  onGoToStep,
  showToast,
}) {
  const yearSelectId = useId();
  const classSelectId = useId();
  const copySourceId = useId();
  const scopeKey = `${selectedSessionId || ''}::${selectedClassId || ''}`;

  const [actionError, setActionError] = useState('');
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [catalogDialogOpen, setCatalogDialogOpen] = useState(false);
  const [copyDialogOpen, setCopyDialogOpen] = useState(false);
  const [copySourceClassId, setCopySourceClassId] = useState('');
  const [copyBusy, setCopyBusy] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [rowDrafts, setRowDrafts] = useState({});
  const [editingState, setEditingState] = useState(null);
  const [teacherBusySubject, setTeacherBusySubject] = useState('');
  const [removingAssignmentId, setRemovingAssignmentId] = useState('');
  const [pendingRemoval, setPendingRemoval] = useState(null);
  const [removingKey, setRemovingKey] = useState('');
  const [removeDialogError, setRemoveDialogError] = useState('');
  const [prevScopeKey, setPrevScopeKey] = useState(scopeKey);

  if (scopeKey !== prevScopeKey) {
    setPrevScopeKey(scopeKey);
    setActionError('');
    setEditingState(null);
    setRowDrafts({});
    setCopyDialogOpen(false);
    setCopySourceClassId('');
    setCopyError('');
  }

  const mappedList = useMemo(() => classSubjects?.data || [], [classSubjects?.data]);
  const assignmentsList = useMemo(() => curriculumAssignments?.data || [], [curriculumAssignments?.data]);
  const selectedSession = useMemo(() => sessionsList.find((s) => s.id === selectedSessionId) || null, [sessionsList, selectedSessionId]);
  const activeSession = useMemo(() => sessionsList.find((s) => Boolean(s.isActive)) || null, [sessionsList]);
  const selectedClass = useMemo(() => classesList.find((c) => c.id === selectedClassId) || null, [classesList, selectedClassId]);
  const selectedClassLabel = formatClassDisplayName(selectedClass);
  const otherClasses = useMemo(() => classesList.filter((c) => c.id !== selectedClassId), [classesList, selectedClassId]);
  const effectiveCopySourceId = copySourceClassId && otherClasses.some((c) => c.id === copySourceClassId) ? copySourceClassId : '';
  const assignableTeachers = useMemo(
    () => teachersList.filter((t) => t?.id && (!t.employmentStatus || t.employmentStatus === 'ACTIVE')),
    [teachersList]
  );
  const teacherNameById = useMemo(() => new Map(teachersList.filter((t) => t?.id).map((t) => [t.id, t.fullName])), [teachersList]);
  const mappedSubjectIds = useMemo(() => new Set(mappedList.map((m) => m.subjectId)), [mappedList]);
  const assignmentsBySubjectId = useMemo(() => {
    const map = new Map();
    for (const a of assignmentsList) {
      if (!a?.subjectId) continue;
      const list = map.get(a.subjectId) || [];
      list.push(a);
      map.set(a.subjectId, list);
    }
    return map;
  }, [assignmentsList]);
  const summary = useMemo(() => summarizeClassAssignments(mappedList, assignmentsList), [mappedList, assignmentsList]);
  const classTeacherNames = useMemo(
    () => summary.classTeachers.map((ct) => ct.teacherName || teacherNameById.get(ct.teacherProfileId) || 'Assigned').filter(Boolean),
    [summary.classTeachers, teacherNameById]
  );

  const teachersStillLoading = Boolean(curriculumAssignments?.loading || teachersLoading);
  const canEditScope = Boolean(selectedSessionId && selectedClassId);

  function handleScopeChange(callback, value) {
    setActionError('');
    setEditingState(null);
    setRowDrafts({});
    setCopyDialogOpen(false);
    setCopySourceClassId('');
    setCopyError('');
    callback?.(value);
  }

  function openCopyDialog() {
    setCopyError('');
    setCopySourceClassId(otherClasses[0]?.id || '');
    setCopyDialogOpen(true);
  }

  async function handleCopySubjects(event) {
    event?.preventDefault?.();
    if (!canEditScope || !effectiveCopySourceId || copyBusy) return;
    setCopyBusy(true);
    setCopyError('');
    let addedCount = 0;
    let alreadyMappedCount = 0;
    try {
      const sourceRes = await apiFetch(
        `/api/v1/classes/${encodeURIComponent(effectiveCopySourceId)}/subjects?academicSessionId=${encodeURIComponent(selectedSessionId)}`
      );
      const sourceMappings = Array.isArray(sourceRes?.data) ? sourceRes.data : [];
      if (sourceMappings.length === 0) {
        setCopyError('The selected class has no subjects for this academic year.');
        return;
      }
      const seen = new Set();
      const toCopy = sourceMappings.filter((m) => {
        if (!m?.subjectId || mappedSubjectIds.has(m.subjectId) || seen.has(m.subjectId)) return false;
        seen.add(m.subjectId);
        return true;
      });
      if (toCopy.length === 0) {
        setCopyDialogOpen(false);
        showToast?.({ variant: 'info', title: 'Already up to date', message: 'All subjects from that class are already added here.' });
        return;
      }
      const results = await Promise.allSettled(
        toCopy.map((mapping) =>
          apiFetch(`/api/v1/classes/${selectedClassId}/subjects`, {
            method: 'POST',
            body: { academicSessionId: selectedSessionId, subjectId: mapping.subjectId },
          })
        )
      );
      const failures = [];
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') addedCount += 1;
        else if (result.reason?.status === 409) alreadyMappedCount += 1;
        else failures.push(`${toCopy[index].subjectName || toCopy[index].subjectId}: ${result.reason?.message || 'Unable to copy.'}`);
      });
      if (addedCount > 0 || alreadyMappedCount > 0) classSubjects?.reload?.();
      if (failures.length > 0) {
        setCopyError(`${addedCount > 0 ? `Copied ${addedCount} subject(s). ` : ''}${failures.join(' ')}`);
        return;
      }
      setCopyDialogOpen(false);
      setCopySourceClassId('');
      showToast?.({
        variant: 'success',
        title: 'Subjects copied',
        message: addedCount > 0
          ? `Copied ${addedCount} ${addedCount === 1 ? 'subject' : 'subjects'}${alreadyMappedCount > 0 ? ` (${alreadyMappedCount} already added)` : ''}.`
          : 'All subjects from that class were already added.',
      });
    } catch (err) {
      setCopyError(err?.message || 'Unable to copy subjects from the selected class.');
    } finally {
      setCopyBusy(false);
    }
  }

  function updateRowDraft(subjectId, patch) {
    setRowDrafts((prev) => ({
      ...prev,
      [subjectId]: {
        teacherProfileId: prev[subjectId]?.teacherProfileId ?? '',
        responsibilityCategory: prev[subjectId]?.responsibilityCategory || DEFAULT_ROLE,
        ...patch,
      },
    }));
  }

  async function handleSaveTeacher(subjectId, replacingAssignment = null) {
    const draft = rowDrafts[subjectId] || {};
    const teacherProfileId = draft.teacherProfileId || '';
    const responsibilityCategory = draft.responsibilityCategory || DEFAULT_ROLE;
    if (!canEditScope || !subjectId || !teacherProfileId) return;

    const existingRole = replacingAssignment?.responsibilityCategory || DEFAULT_ROLE;
    if (replacingAssignment && replacingAssignment.teacherProfileId === teacherProfileId && existingRole === responsibilityCategory) {
      setEditingState(null);
      return;
    }

    setActionError('');
    setTeacherBusySubject(subjectId);
    try {
      if (replacingAssignment?.id) {
        await apiFetch(`/api/v1/teacher-assignments/${replacingAssignment.id}`, { method: 'DELETE' });
      }
      await apiFetch('/api/v1/teacher-assignments', {
        method: 'POST',
        body: { academicSessionId: selectedSessionId, classId: selectedClassId, subjectId, teacherProfileId, responsibilityCategory },
      });
      curriculumAssignments?.reload?.();
      setEditingState(null);
      setRowDrafts((prev) => {
        const next = { ...prev };
        delete next[subjectId];
        return next;
      });
      showToast?.({
        variant: 'success',
        title: replacingAssignment ? 'Teacher updated' : 'Teacher assigned',
        message: responsibilityCategory === 'CLASS_TEACHER' ? 'Assigned as Class Teacher.' : 'Assigned as Regular Teacher.',
      });
    } catch (err) {
      if (replacingAssignment?.id) curriculumAssignments?.reload?.();
      if (err?.status === 409) {
        setEditingState(null);
        curriculumAssignments?.reload?.();
        showToast?.({ variant: 'info', title: 'Teacher already assigned', message: 'This teacher is already assigned to this subject.' });
      } else {
        setActionError(err?.message || 'Unable to save teacher assignment.');
      }
    } finally {
      setTeacherBusySubject('');
    }
  }

  async function handleRemoveTeacher(assignment, subjectName) {
    if (!assignment?.id) return;
    setActionError('');
    setRemovingAssignmentId(assignment.id);
    try {
      await apiFetch(`/api/v1/teacher-assignments/${assignment.id}`, { method: 'DELETE' });
      curriculumAssignments?.reload?.();
      showToast?.({ variant: 'success', title: 'Teacher removed', message: `Removed teacher from ${subjectName || 'subject'}.` });
    } catch (err) {
      setActionError(err?.message || 'Unable to remove teacher assignment.');
    } finally {
      setRemovingAssignmentId('');
    }
  }

  async function handleConfirmRemoveSubject(mapping) {
    const sessionIdForDelete = mapping?.academicSessionId || selectedSessionId;
    if (!selectedClassId || !mapping?.subjectId || !sessionIdForDelete) return;
    setRemoveDialogError('');
    setRemovingKey(mapping.id || mapping.subjectId);
    try {
      await apiFetch(
        `/api/v1/classes/${selectedClassId}/subjects/${mapping.subjectId}?academicSessionId=${encodeURIComponent(sessionIdForDelete)}`,
        { method: 'DELETE' }
      );
      classSubjects?.reload?.();
      curriculumAssignments?.reload?.();
      setPendingRemoval(null);
      showToast?.({ variant: 'success', title: 'Subject removed', message: `${mapping.subjectName || 'Subject'} removed from class.` });
    } catch (err) {
      setRemoveDialogError(err?.message || 'Unable to remove subject from class.');
    } finally {
      setRemovingKey('');
    }
  }

  function startTeacherEdit(subjectId, mode, replacingAssignment = null) {
    setRowDrafts((prev) => ({
      ...prev,
      [subjectId]: {
        teacherProfileId: replacingAssignment?.teacherProfileId || '',
        responsibilityCategory: replacingAssignment?.responsibilityCategory || DEFAULT_ROLE,
      },
    }));
    setEditingState({ scopeKey, subjectId, mode, replacingAssignment });
  }

  function renderTeacherControls(mapping, isMobile) {
    const subjectLabel = mapping.subjectName || mapping.subjectId;
    const subjectAssignments = assignmentsBySubjectId.get(mapping.subjectId) || [];
    const primaryAssignment = subjectAssignments[0] || null;
    const isEditing = editingState?.scopeKey === scopeKey && editingState?.subjectId === mapping.subjectId;
    const isReplaceMode = isEditing && editingState?.mode === 'replace';
    const replacingAssignment = isReplaceMode ? editingState?.replacingAssignment || primaryAssignment : null;
    const draft = rowDrafts[mapping.subjectId] || {
      teacherProfileId: isReplaceMode ? replacingAssignment?.teacherProfileId || '' : '',
      responsibilityCategory: isReplaceMode ? replacingAssignment?.responsibilityCategory || DEFAULT_ROLE : DEFAULT_ROLE,
    };
    const busy = teacherBusySubject === mapping.subjectId;

    if (teachersStillLoading) return <span className="text-xs text-fk-muted">Loading teachers…</span>;

    if (subjectAssignments.length > 0 && !isEditing) {
      return (
        <div className={isMobile ? 'space-y-2.5' : 'flex flex-wrap items-center gap-1.5'}>
          <div className="flex flex-wrap items-center gap-1.5">
            {subjectAssignments.map((a) => {
              const teacherLabel = a.teacherName || teacherNameById.get(a.teacherProfileId) || a.teacherProfileId;
              const isClassTeacher = a.responsibilityCategory === 'CLASS_TEACHER';
              const isRemovingThis = removingAssignmentId === a.id;
              return (
                <span
                  key={a.id}
                  title={isClassTeacher ? 'Class Teacher' : 'Regular Teacher'}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border border-line text-xs font-medium text-navy',
                    isMobile ? 'min-h-9 bg-white px-3 py-1' : 'bg-cream-2 px-2.5 py-0.5'
                  )}
                >
                  <span>{teacherLabel}</span>
                  {isClassTeacher ? (
                    <Badge variant="warning" className="px-1.5 py-0 text-[10px]">Class Teacher</Badge>
                  ) : (
                    <span className="text-[10px] font-normal text-fk-muted">Regular</span>
                  )}
                  <button
                    type="button"
                    disabled={isRemovingThis || busy}
                    onClick={() => handleRemoveTeacher(a, subjectLabel)}
                    aria-label={`Remove ${teacherLabel} from ${subjectLabel}`}
                    title={`Remove ${teacherLabel}`}
                    className={cn(
                      'inline-flex items-center justify-center rounded-full text-fk-muted transition hover:bg-fk-danger/10 hover:text-fk-danger disabled:opacity-50',
                      isMobile ? 'h-6 w-6' : 'ml-0.5 h-4 w-4'
                    )}
                  >
                    ×
                  </button>
                </span>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {subjectAssignments.length === 1 ? (
              <Button type="button" size="sm" variant="outline" className={isMobile ? 'max-sm:min-h-11' : undefined} onClick={() => startTeacherEdit(mapping.subjectId, 'replace', primaryAssignment)}>
                Edit
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" className={isMobile ? 'max-sm:min-h-11' : undefined} onClick={() => startTeacherEdit(mapping.subjectId, 'add', null)}>
              + Assign
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div className={isMobile ? 'flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center' : 'flex flex-wrap items-center gap-1.5'}>
        <Select
          className={isMobile ? 'w-full sm:h-9 sm:w-44' : 'h-8 w-40'}
          value={draft.teacherProfileId}
          disabled={busy}
          onChange={(e) => updateRowDraft(mapping.subjectId, { teacherProfileId: e.target.value })}
          aria-label={`Select teacher for ${subjectLabel}`}
        >
          <option value="">Select teacher…</option>
          {assignableTeachers.map((t) => (
            <option key={t.id} value={t.id}>{t.fullName}</option>
          ))}
        </Select>
        <Select
          className={isMobile ? 'w-full sm:h-9 sm:w-36' : 'h-8 w-36'}
          value={draft.responsibilityCategory}
          disabled={busy}
          onChange={(e) => updateRowDraft(mapping.subjectId, { responsibilityCategory: e.target.value })}
          aria-label={`Select role for ${subjectLabel}`}
        >
          <option value="REGULAR_TEACHER">Regular Teacher</option>
          <option value="CLASS_TEACHER">Class Teacher</option>
        </Select>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={isMobile ? 'flex-1 max-sm:min-h-11 sm:flex-none' : undefined}
            disabled={busy || !draft.teacherProfileId}
            onClick={() => handleSaveTeacher(mapping.subjectId, replacingAssignment)}
          >
            {busy ? 'Saving…' : isReplaceMode ? 'Save' : 'Assign'}
          </Button>
          {isEditing ? (
            <Button type="button" size="sm" variant="ghost" className={isMobile ? 'max-sm:min-h-11' : undefined} disabled={busy} onClick={() => setEditingState(null)}>
              Cancel
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_1fr]">
      <aside className="hidden lg:block" aria-label="Classes list">
        <Card className="sticky top-4 overflow-hidden">
          <div className="flex items-center justify-between border-b border-line bg-cream/60 px-4 py-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-navy">Classes</h3>
            <span className="text-xs font-medium text-fk-muted tabular-nums">{classesList.length}</span>
          </div>
          {classesList.length === 0 ? (
            <p className="px-4 py-5 text-xs text-fk-muted">No classes created yet.</p>
          ) : (
            <nav className="max-h-[calc(100vh-220px)] space-y-1 overflow-y-auto p-2">
              {classesList.map((cls) => {
                const isSelected = cls.id === selectedClassId;
                const count = isSelected && !classSubjects?.loading ? mappedList.length : readSubjectCount(classSubjectCountByClassId, cls.id);
                return (
                  <button
                    key={cls.id}
                    type="button"
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={() => handleScopeChange(onSelectClassId, cls.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60',
                      isSelected ? 'border-navy bg-navy text-white shadow-sm' : 'border-transparent bg-transparent text-navy hover:border-line hover:bg-cream/70'
                    )}
                  >
                    <span className="truncate">{formatClassDisplayName(cls) || cls.name}</span>
                    {count !== null ? (
                      <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums', isSelected ? 'bg-white/20 text-white' : 'bg-cream-2 text-fk-muted')}>
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          )}
        </Card>
      </aside>

      <Card className="min-w-0 overflow-hidden">
        <CardHeader className="space-y-3 border-b border-line">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1.5">
              <CardTitle className="truncate font-serif text-lg font-semibold text-navy">
                {selectedClassLabel || 'Class Subjects & Teachers'}
              </CardTitle>
              {canEditScope ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="info" className="tabular-nums">
                    {summary.subjectCount} {summary.subjectCount === 1 ? 'Subject' : 'Subjects'}
                  </Badge>
                  {classTeacherNames.length > 0 ? (
                    <Badge variant="warning">Class Teacher: {classTeacherNames.join(', ')}</Badge>
                  ) : (
                    <Badge variant="default" className="text-fk-muted">No Class Teacher</Badge>
                  )}
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:shrink-0 lg:items-center">
              <div>
                <Label htmlFor={yearSelectId} className="mb-1 block text-[11px] text-fk-muted lg:sr-only">Academic Year</Label>
                <Select id={yearSelectId} value={selectedSessionId || ''} onChange={(e) => handleScopeChange(onSelectSessionId, e.target.value)} className="w-full sm:h-9 lg:w-44" aria-label="Academic Year">
                  {sessionsList.length === 0 ? <option value="">No academic years</option> : null}
                  {sessionsList.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                  ))}
                </Select>
              </div>
              <div className="lg:hidden">
                <Label htmlFor={classSelectId} className="mb-1 block text-[11px] text-fk-muted">Class</Label>
                <Select id={classSelectId} value={selectedClassId || ''} onChange={(e) => handleScopeChange(onSelectClassId, e.target.value)} className="w-full sm:h-9" aria-label="Class">
                  {classesList.length === 0 ? <option value="">No classes</option> : null}
                  {classesList.map((c) => (
                    <option key={c.id} value={c.id}>{formatClassDisplayName(c) || c.name}</option>
                  ))}
                </Select>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" disabled={!canEditScope} className="max-sm:min-h-11" onClick={() => setAddDialogOpen(true)}>+ Add Subjects</Button>
            <Button type="button" variant="outline" size="sm" disabled={!canEditScope || otherClasses.length === 0} className="max-sm:min-h-11" onClick={openCopyDialog}>Copy from Class</Button>
            <Button type="button" variant="ghost" size="sm" className="max-sm:min-h-11" onClick={() => setCatalogDialogOpen(true)}>Manage Subjects</Button>
          </div>
        </CardHeader>

        {selectedSession && !selectedSession.isActive ? (
          <div role="status" className="flex flex-col gap-2 border-b border-fk-gold/50 bg-fk-gold/10 px-4 py-2.5 text-xs text-fk-ink sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <span>Viewing inactive year <strong>{selectedSession.name}</strong>. Switch to the active year unless configuring a future or past year.</span>
            {activeSession && activeSession.id !== selectedSession.id ? (
              <Button type="button" size="sm" variant="outline" onClick={() => handleScopeChange(onSelectSessionId, activeSession.id)} className="shrink-0 bg-fk-surface max-sm:min-h-11">
                Use Active Year
              </Button>
            ) : null}
          </div>
        ) : null}

        <CardContent className="p-0">
          {actionError ? <div className="p-4 sm:px-5"><ErrorBanner title="Curriculum action error" message={actionError} /></div> : null}
          {curriculumAssignments?.errorMsg ? (
            <div className="px-4 pt-4 sm:px-5">
              <ErrorBanner title="Could not load teacher assignments" message={curriculumAssignments.errorMsg} onRetry={curriculumAssignments.reload} />
            </div>
          ) : null}

          {!canEditScope ? (
            <div className="p-4 sm:p-5">
              <EmptyState
                variant="plain"
                title={!selectedSessionId ? 'No academic year selected' : 'No class selected'}
                description={!selectedSessionId ? 'Create or activate an academic year first to assign subjects and teachers.' : 'Create a class first to map subjects and assign teachers.'}
                action={onGoToStep ? (
                  <Button type="button" size="sm" className="max-sm:min-h-11" onClick={() => onGoToStep(!selectedSessionId ? 'sessions' : 'classes')}>
                    {!selectedSessionId ? 'Go to Academic Years' : 'Go to Classes'}
                  </Button>
                ) : null}
              />
            </div>
          ) : classSubjects?.loading ? (
            <div className="p-4 sm:p-5"><LoadingSkeleton rows={3} /></div>
          ) : classSubjects?.errorMsg ? (
            <div className="p-4 sm:p-5">
              <ErrorBanner title="Could not load class subjects" message={classSubjects.errorMsg} onRetry={classSubjects.reload} />
            </div>
          ) : mappedList.length === 0 ? (
            <div className="p-4 sm:p-5">
              <EmptyState
                variant="plain"
                title="No subjects added to this class yet"
                description="Add subjects or copy a curriculum from another class to enable attendance, exams, and timetable."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button type="button" size="sm" className="max-sm:min-h-11" onClick={() => setAddDialogOpen(true)}>+ Add Subjects</Button>
                    {otherClasses.length > 0 ? (
                      <Button type="button" variant="outline" size="sm" className="max-sm:min-h-11" onClick={openCopyDialog}>Copy from Class</Button>
                    ) : null}
                  </div>
                }
              />
            </div>
          ) : (
            <div className="space-y-3">
              {!teachersLoading && assignableTeachers.length === 0 ? (
                <p className="px-4 pt-3 text-xs text-fk-muted sm:px-5">
                  No active teachers available to assign.{' '}
                  <Link href="/admin/teachers" className="font-medium text-navy underline-offset-2 hover:underline">Add active teachers in Teachers</Link>.
                </p>
              ) : null}

              <div className="hidden lg:block">
                <Table variant="plain" refreshing={Boolean(classSubjects?.isRefreshing || curriculumAssignments?.isRefreshing)}>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="sticky left-0 z-10 w-14 border-r border-fk-border/60 bg-fk-canvas pl-5 pr-2">Sl No</TableHead>
                      <TableHead className="pl-4">Subject</TableHead>
                      <TableHead>Assigned Teacher(s)</TableHead>
                      <TableHead className="pr-5 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {mappedList.map((m, i) => (
                      <TableRow key={m.id} className="group">
                        <TableCell className="sticky left-0 z-[1] w-14 border-r border-fk-border/60 bg-fk-surface pl-5 pr-2 text-fk-muted tabular-nums group-hover:bg-fk-tint">{i + 1}</TableCell>
                        <TableCell className="whitespace-normal pl-4">
                          <div className="font-medium text-navy">{m.subjectName || m.subjectId}</div>
                          {m.subjectCode ? <div className="font-mono text-[11px] text-fk-muted">{m.subjectCode}</div> : null}
                        </TableCell>
                        <TableCell className="whitespace-normal">{renderTeacherControls(m, false)}</TableCell>
                        <TableCell className="pr-5 text-right">
                          <Button type="button" variant="destructive" size="sm" disabled={removingKey === (m.id || m.subjectId)} onClick={() => { setRemoveDialogError(''); setPendingRemoval(m); }}>
                            {removingKey === (m.id || m.subjectId) ? 'Removing…' : 'Remove'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-2.5 p-4 lg:hidden">
                {mappedList.map((m, i) => (
                  <div key={m.id} className="sms-cv-row space-y-3 rounded-xl border border-line bg-cream/40 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-navy">
                          <span className="mr-1.5 text-xs font-normal text-fk-muted tabular-nums">{i + 1}.</span>
                          {m.subjectName || m.subjectId}
                        </p>
                        {m.subjectCode ? <p className="mt-0.5 font-mono text-xs text-fk-muted">{m.subjectCode}</p> : null}
                      </div>
                      <Button type="button" variant="destructive" size="sm" className="shrink-0 max-sm:min-h-11" disabled={removingKey === (m.id || m.subjectId)} onClick={() => { setRemoveDialogError(''); setPendingRemoval(m); }}>
                        {removingKey === (m.id || m.subjectId) ? 'Removing…' : 'Remove'}
                      </Button>
                    </div>
                    {renderTeacherControls(m, true)}
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Suspense fallback={null}>
        {addDialogOpen && canEditScope ? (
          <LazyAddSubjectsDialog
            open
            onClose={() => setAddDialogOpen(false)}
            classId={selectedClassId}
            classNameLabel={selectedClassLabel}
            sessionId={selectedSessionId}
            subjectsList={subjectsList}
            mappedSubjectIds={mappedSubjectIds}
            teachersList={teachersList}
            onSubjectsChanged={onSubjectsChanged}
            onAdded={(summaryMsg, meta) => {
              classSubjects?.reload?.();
              curriculumAssignments?.reload?.();
              showToast?.({
                variant: meta?.hasFailures ? 'warning' : 'success',
                title: meta?.hasFailures ? 'Partially updated' : 'Class subjects updated',
                message: summaryMsg,
              });
            }}
            showToast={showToast}
          />
        ) : null}
        {catalogDialogOpen ? (
          <LazySubjectsCatalogDialog
            open
            onClose={() => setCatalogDialogOpen(false)}
            subjectsList={subjectsList}
            onSubjectsChanged={() => {
              onSubjectsChanged?.();
              classSubjects?.reload?.();
            }}
            showToast={showToast}
          />
        ) : null}
      </Suspense>

      <Dialog
        open={copyDialogOpen}
        onClose={copyBusy ? undefined : () => setCopyDialogOpen(false)}
        title="Copy Subjects from Another Class"
        titleClassName="text-base"
        description={`Copy subjects into ${selectedClassLabel || 'this class'} for ${selectedSession?.name || 'the selected academic year'}. Already added subjects are skipped.`}
      >
        <form onSubmit={handleCopySubjects} className="space-y-4">
          {copyError ? <ErrorBanner title="Could not copy subjects" message={copyError} /> : null}
          <div className="space-y-1.5">
            <Label htmlFor={copySourceId} required>Source Class</Label>
            <Select id={copySourceId} value={effectiveCopySourceId} onChange={(e) => { setCopySourceClassId(e.target.value); setCopyError(''); }} disabled={copyBusy} required>
              <option value="">Select another class…</option>
              {otherClasses.map((c) => <option key={c.id} value={c.id}>{formatClassDisplayName(c) || c.name}</option>)}
            </Select>
          </div>
          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" disabled={copyBusy} className="max-sm:min-h-11" onClick={() => setCopyDialogOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={copyBusy || !effectiveCopySourceId} className="max-sm:min-h-11">{copyBusy ? 'Copying…' : 'Copy Subjects'}</Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(pendingRemoval)}
        onClose={removingKey ? undefined : () => { setPendingRemoval(null); setRemoveDialogError(''); }}
        title="Remove subject from class?"
        titleClassName="text-base"
        description={pendingRemoval ? `Remove ${pendingRemoval.subjectName || 'this subject'} from this class for the selected academic year.` : undefined}
      >
        <div className="space-y-4">
          {removeDialogError ? <ErrorBanner title="Could not remove subject" message={removeDialogError} /> : null}
          <p className="text-sm text-fk-muted">Historical exam marks and past attendance records remain safe and will not be deleted.</p>
          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" disabled={Boolean(removingKey)} className="max-sm:min-h-11" onClick={() => { setPendingRemoval(null); setRemoveDialogError(''); }}>Cancel</Button>
            <Button type="button" variant="destructive" disabled={Boolean(removingKey)} className="max-sm:min-h-11" onClick={() => handleConfirmRemoveSubject(pendingRemoval)}>
              {removingKey ? 'Removing…' : 'Remove Subject'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
