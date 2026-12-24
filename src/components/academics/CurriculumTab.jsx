'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { suggestSubjectCode } from '@/components/academics/academics-helpers';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { apiFetch } from '@/lib/http/api-client';

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function formatClassOptionLabel(cls) {
  if (!cls) return '';
  return `${cls.name}${cls.section ? ` - ${cls.section}` : ''} (Grade ${cls.gradeLevel})`;
}

/**
 * Step 4 — Class Subjects & Teachers mapping tab.
 * Connects master subjects to a class for a specific academic year and assigns teachers.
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
 *   classSubjects?: {
 *     data: Array<{
 *       id: string,
 *       academicSessionId: string,
 *       academicSessionName?: string | null,
 *       classId: string,
 *       subjectId: string,
 *       subjectName?: string | null,
 *       subjectCode?: string | null,
 *     }>,
 *     loading: boolean,
 *     errorMsg: string,
 *     reload: () => void,
 *   },
 *   curriculumAssignments?: {
 *     data: Array<{
 *       id: string,
 *       teacherProfileId: string,
 *       teacherName?: string | null,
 *       subjectId: string,
 *       responsibilityCategory?: string,
 *     }>,
 *     loading: boolean,
 *     errorMsg: string,
 *     reload: () => void,
 *   },
 *   onSubjectsChanged?: () => void,
 *   onGoToStep?: (tab: 'sessions' | 'classes' | 'subjects' | 'curriculum') => void,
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
  classSubjects,
  curriculumAssignments,
  onSubjectsChanged,
  onGoToStep,
  showToast,
}) {
  const scopeKey = `${selectedSessionId || ''}::${selectedClassId || ''}`;

  const [actionError, setActionError] = useState('');
  const [copySourceClassId, setCopySourceClassId] = useState('');
  const [copyBusy, setCopyBusy] = useState(false);

  // Batch multi-select add state
  const [checkedSubjects, setCheckedSubjects] = useState({});
  const [batchTeachers, setBatchTeachers] = useState({});
  const [batchBusy, setBatchBusy] = useState(false);

  // Inline create-and-add new subject state
  const [showCreateInline, setShowCreateInline] = useState(false);
  const [inlineName, setInlineName] = useState('');
  const [inlineCode, setInlineCode] = useState('');
  const [inlineCodeEdited, setInlineCodeEdited] = useState(false);
  const [inlineTeacherId, setInlineTeacherId] = useState('');
  const [inlineCreateBusy, setInlineCreateBusy] = useState(false);

  // Row-level teacher edit/assign/remove state
  const [rowTeacherSelections, setRowTeacherSelections] = useState({});
  const [editingTeacherState, setEditingTeacherState] = useState(null);
  const [teacherBusySubject, setTeacherBusySubject] = useState('');
  const [removingAssignmentId, setRemovingAssignmentId] = useState('');

  // Row-level class-subject removal dialog state
  const [pendingRemoval, setPendingRemoval] = useState(null);
  const [removingKey, setRemovingKey] = useState('');
  const [removeDialogError, setRemoveDialogError] = useState('');

  const mappedList = useMemo(() => classSubjects?.data || [], [classSubjects?.data]);
  const assignmentsList = useMemo(
    () => curriculumAssignments?.data || [],
    [curriculumAssignments?.data]
  );

  const selectedSession = useMemo(
    () => sessionsList.find((s) => s.id === selectedSessionId) || null,
    [sessionsList, selectedSessionId]
  );

  const activeSession = useMemo(
    () => sessionsList.find((s) => Boolean(s.isActive)) || null,
    [sessionsList]
  );

  const otherClasses = useMemo(
    () => classesList.filter((c) => c.id !== selectedClassId),
    [classesList, selectedClassId]
  );

  const effectiveCopySourceId = useMemo(
    () =>
      copySourceClassId && otherClasses.some((c) => c.id === copySourceClassId)
        ? copySourceClassId
        : '',
    [copySourceClassId, otherClasses]
  );

  const assignableTeachers = useMemo(
    () =>
      teachersList.filter(
        (t) => !t?.employmentStatus || t.employmentStatus === 'ACTIVE'
      ),
    [teachersList]
  );

  const teacherNameById = useMemo(() => {
    const map = new Map();
    for (const t of teachersList) {
      if (t?.id) map.set(t.id, t.fullName);
    }
    return map;
  }, [teachersList]);

  const mappedSubjectIds = useMemo(
    () => new Set(mappedList.map((m) => m.subjectId)),
    [mappedList]
  );

  const unmappedSubjects = useMemo(
    () => subjectsList.filter((s) => !mappedSubjectIds.has(s.id)),
    [subjectsList, mappedSubjectIds]
  );

  const activeCheckedIds = useMemo(
    () => unmappedSubjects.filter((s) => Boolean(checkedSubjects[s.id])).map((s) => s.id),
    [unmappedSubjects, checkedSubjects]
  );

  const existingSubjectCodes = useMemo(
    () => subjectsList.map((s) => s.code).filter(Boolean),
    [subjectsList]
  );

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

  const teachersStillLoading = Boolean(curriculumAssignments?.loading || teachersLoading);

  function handleScopeChange(callback, value) {
    setActionError('');
    setEditingTeacherState(null);
    setRowTeacherSelections({});
    setCheckedSubjects({});
    setBatchTeachers({});
    callback?.(value);
  }

  async function handleCopySubjectsFromClass() {
    if (
      !selectedSessionId ||
      !selectedClassId ||
      !effectiveCopySourceId ||
      effectiveCopySourceId === selectedClassId
    ) {
      return;
    }

    setCopyBusy(true);
    setActionError('');
    let addedCount = 0;
    let alreadyMappedCount = 0;

    try {
      const sourceRes = await apiFetch(
        `/api/v1/classes/${effectiveCopySourceId}/subjects?academicSessionId=${encodeURIComponent(
          selectedSessionId
        )}`
      );
      const sourceMappings = Array.isArray(sourceRes?.data) ? sourceRes.data : [];

      if (sourceMappings.length === 0) {
        showToast?.({
          variant: 'info',
          title: 'No subjects to copy',
          message: 'The selected class has no subjects for this academic year.',
        });
        return;
      }

      const toCopy = sourceMappings.filter(
        (m) => m?.subjectId && !mappedSubjectIds.has(m.subjectId)
      );

      if (toCopy.length === 0) {
        showToast?.({
          variant: 'info',
          title: 'Already up to date',
          message: 'All subjects from that class are already added here.',
        });
        return;
      }

      for (const mapping of toCopy) {
        try {
          await apiFetch(`/api/v1/classes/${selectedClassId}/subjects`, {
            method: 'POST',
            body: {
              academicSessionId: selectedSessionId,
              subjectId: mapping.subjectId,
            },
          });
          addedCount += 1;
        } catch (err) {
          if (err?.status === 409) {
            alreadyMappedCount += 1;
          } else {
            throw err;
          }
        }
      }

      classSubjects?.reload?.();
      setCopySourceClassId('');
      showToast?.({
        variant: 'success',
        title: 'Subjects copied',
        message:
          addedCount > 0
            ? `Copied ${addedCount} ${addedCount === 1 ? 'subject' : 'subjects'}${
                alreadyMappedCount > 0 ? ` (${alreadyMappedCount} already added)` : ''
              }.`
            : 'All subjects from that class were already added.',
      });
    } catch (err) {
      if (addedCount > 0) {
        classSubjects?.reload?.();
      }
      setActionError(err?.message || 'Unable to copy subjects from the selected class.');
    } finally {
      setCopyBusy(false);
    }
  }

  function toggleSubjectChecked(subjectId) {
    setCheckedSubjects((prev) => {
      const next = { ...prev };
      if (next[subjectId]) {
        delete next[subjectId];
      } else {
        next[subjectId] = true;
      }
      return next;
    });
  }

  function handleSelectAllUnmapped() {
    const next = {};
    for (const sub of unmappedSubjects) {
      next[sub.id] = true;
    }
    setCheckedSubjects(next);
  }

  function handleClearUnmapped() {
    setCheckedSubjects({});
    setBatchTeachers({});
  }

  async function handleAddSelectedSubjects(event) {
    event.preventDefault();
    if (!selectedSessionId || !selectedClassId || activeCheckedIds.length === 0) return;

    setActionError('');
    setBatchBusy(true);

    const selectedItems = unmappedSubjects.filter((s) => Boolean(checkedSubjects[s.id]));
    let mappedCount = 0;
    let alreadyMappedCount = 0;
    let teacherAssignedCount = 0;
    const succeededSubjectIds = new Set();
    const failures = [];

    try {
      for (const sub of selectedItems) {
        let mappingOk = false;

        try {
          await apiFetch(`/api/v1/classes/${selectedClassId}/subjects`, {
            method: 'POST',
            body: {
              academicSessionId: selectedSessionId,
              subjectId: sub.id,
            },
          });
          mappedCount += 1;
          mappingOk = true;
          succeededSubjectIds.add(sub.id);
        } catch (err) {
          if (err?.status === 409) {
            alreadyMappedCount += 1;
            mappingOk = true;
            succeededSubjectIds.add(sub.id);
          } else {
            failures.push(`${sub.name}: ${err?.message || 'Unable to add subject.'}`);
          }
        }

        const chosenTeacherId = batchTeachers[sub.id] || '';
        if (mappingOk && chosenTeacherId) {
          try {
            await apiFetch('/api/v1/teacher-assignments', {
              method: 'POST',
              body: {
                academicSessionId: selectedSessionId,
                classId: selectedClassId,
                subjectId: sub.id,
                teacherProfileId: chosenTeacherId,
                responsibilityCategory: 'REGULAR_TEACHER',
              },
            });
            teacherAssignedCount += 1;
          } catch (err) {
            if (err?.status !== 409) {
              failures.push(
                `${sub.name} (teacher): ${err?.message || 'Unable to assign teacher.'}`
              );
            }
          }
        }
      }

      if (mappedCount > 0 || alreadyMappedCount > 0) {
        classSubjects?.reload?.();
      }
      if (teacherAssignedCount > 0) {
        curriculumAssignments?.reload?.();
      }

      if (succeededSubjectIds.size > 0) {
        setCheckedSubjects((prev) => {
          const next = { ...prev };
          for (const id of succeededSubjectIds) {
            delete next[id];
          }
          return next;
        });
        setBatchTeachers((prev) => {
          const next = { ...prev };
          for (const id of succeededSubjectIds) {
            delete next[id];
          }
          return next;
        });
      }

      if (failures.length > 0) {
        setActionError(failures.join(' '));
      }

      if (mappedCount > 0 || teacherAssignedCount > 0 || (alreadyMappedCount > 0 && failures.length === 0)) {
        const parts = [];
        if (mappedCount > 0) {
          parts.push(`added ${mappedCount} ${mappedCount === 1 ? 'subject' : 'subjects'}`);
        }
        if (teacherAssignedCount > 0) {
          parts.push(
            `assigned ${teacherAssignedCount} ${teacherAssignedCount === 1 ? 'teacher' : 'teachers'}`
          );
        }
        if (alreadyMappedCount > 0) {
          parts.push(`${alreadyMappedCount} already added`);
        }
        const summary = parts.join(', ');
        showToast?.({
          variant: 'success',
          title: 'Class subjects updated',
          message: summary ? `${summary.charAt(0).toUpperCase()}${summary.slice(1)}.` : undefined,
        });
      }
    } finally {
      setBatchBusy(false);
    }
  }

  function handleInlineNameChange(event) {
    const nextName = event.target.value;
    setInlineName(nextName);
    if (!inlineCodeEdited) {
      setInlineCode(suggestSubjectCode(nextName, existingSubjectCodes));
    }
  }

  async function handleCreateAndAddInline(event) {
    event.preventDefault();
    if (!selectedSessionId || !selectedClassId) return;

    const trimmedName = inlineName.trim();
    const normalizedCode = inlineCode.trim().toUpperCase();
    if (!trimmedName || !normalizedCode) {
      setActionError('Subject name and short code are required.');
      return;
    }

    setActionError('');
    setInlineCreateBusy(true);
    let subjectCreated = false;
    let subjectMapped = false;

    try {
      const createdRes = await apiFetch('/api/v1/subjects', {
        method: 'POST',
        body: {
          name: trimmedName,
          code: normalizedCode,
        },
      });
      const newSubjectId = createdRes?.data?.id;
      if (!newSubjectId) {
        throw new Error('Subject creation failed.');
      }
      subjectCreated = true;

      await apiFetch(`/api/v1/classes/${selectedClassId}/subjects`, {
        method: 'POST',
        body: {
          academicSessionId: selectedSessionId,
          subjectId: newSubjectId,
        },
      });
      subjectMapped = true;

      if (inlineTeacherId) {
        await apiFetch('/api/v1/teacher-assignments', {
          method: 'POST',
          body: {
            academicSessionId: selectedSessionId,
            classId: selectedClassId,
            subjectId: newSubjectId,
            teacherProfileId: inlineTeacherId,
            responsibilityCategory: 'REGULAR_TEACHER',
          },
        });
      }

      onSubjectsChanged?.();
      classSubjects?.reload?.();
      if (inlineTeacherId) {
        curriculumAssignments?.reload?.();
      }

      setInlineName('');
      setInlineCode('');
      setInlineCodeEdited(false);
      setInlineTeacherId('');
      setShowCreateInline(false);

      showToast?.({
        variant: 'success',
        title: 'Subject created and added',
        message: `${createdRes?.data?.code || normalizedCode} — ${
          createdRes?.data?.name || trimmedName
        } added to class.`,
      });
    } catch (err) {
      if (subjectCreated) {
        onSubjectsChanged?.();
      }
      if (subjectMapped) {
        classSubjects?.reload?.();
      }
      setActionError(err?.message || 'Unable to create and add subject.');
    } finally {
      setInlineCreateBusy(false);
    }
  }

  async function handleSaveTeacherToSubject(subjectId, replacingAssignment = null) {
    const selectedTeacherId = rowTeacherSelections[subjectId] || '';
    if (!selectedClassId || !selectedSessionId || !subjectId || !selectedTeacherId) return;

    if (replacingAssignment && replacingAssignment.teacherProfileId === selectedTeacherId) {
      setEditingTeacherState(null);
      return;
    }

    setActionError('');
    setTeacherBusySubject(subjectId);

    try {
      if (replacingAssignment?.id) {
        await apiFetch(`/api/v1/teacher-assignments/${replacingAssignment.id}`, {
          method: 'DELETE',
        });
      }

      await apiFetch('/api/v1/teacher-assignments', {
        method: 'POST',
        body: {
          academicSessionId: selectedSessionId,
          classId: selectedClassId,
          subjectId,
          teacherProfileId: selectedTeacherId,
          responsibilityCategory:
            replacingAssignment?.responsibilityCategory || 'REGULAR_TEACHER',
        },
      });

      curriculumAssignments?.reload?.();
      setEditingTeacherState(null);
      setRowTeacherSelections((prev) => {
        const next = { ...prev };
        delete next[subjectId];
        return next;
      });
      showToast?.({
        variant: 'success',
        title: replacingAssignment ? 'Teacher updated' : 'Teacher assigned',
        message: 'Subject teacher assignment saved.',
      });
    } catch (err) {
      if (replacingAssignment?.id) {
        curriculumAssignments?.reload?.();
      }
      if (err?.status === 409) {
        setEditingTeacherState(null);
        curriculumAssignments?.reload?.();
        showToast?.({
          variant: 'info',
          title: 'Teacher already assigned',
          message: 'This teacher is already assigned to the selected subject.',
        });
      } else {
        setActionError(err?.message || 'Unable to assign teacher.');
      }
    } finally {
      setTeacherBusySubject('');
    }
  }

  async function handleRemoveTeacherAssignment(assignment, subjectName) {
    if (!assignment?.id) return;
    setActionError('');
    setRemovingAssignmentId(assignment.id);

    try {
      await apiFetch(`/api/v1/teacher-assignments/${assignment.id}`, {
        method: 'DELETE',
      });
      curriculumAssignments?.reload?.();
      showToast?.({
        variant: 'success',
        title: 'Teacher removed',
        message: `Removed teacher from ${subjectName || 'subject'}.`,
      });
    } catch (err) {
      setActionError(err?.message || 'Unable to remove teacher assignment.');
    } finally {
      setRemovingAssignmentId('');
    }
  }

  async function handleConfirmRemoveClassSubject(mapping) {
    if (!selectedClassId || !mapping?.subjectId) return;
    const sessionIdForDelete = mapping.academicSessionId || selectedSessionId;
    if (!sessionIdForDelete) return;

    setRemoveDialogError('');
    setRemovingKey(mapping.id || mapping.subjectId);

    try {
      await apiFetch(
        `/api/v1/classes/${selectedClassId}/subjects/${
          mapping.subjectId
        }?academicSessionId=${encodeURIComponent(sessionIdForDelete)}`,
        { method: 'DELETE' }
      );
      classSubjects?.reload?.();
      curriculumAssignments?.reload?.();
      setPendingRemoval(null);
      showToast?.({
        variant: 'success',
        title: 'Subject removed',
        message: `${mapping.subjectName || 'Subject'} removed from class.`,
      });
    } catch (err) {
      setRemoveDialogError(err?.message || 'Unable to remove subject from class.');
    } finally {
      setRemovingKey('');
    }
  }

  const allUnmappedSelected =
    unmappedSubjects.length > 0 && activeCheckedIds.length === unmappedSubjects.length;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="font-serif text-lg font-semibold text-navy">
            Class Subjects &amp; Teachers
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Map subjects to a class and assign teachers for attendance, exams, and timetable.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        <section className="space-y-3 border-t border-line px-4 py-4 sm:px-5">
          <h3 className="text-sm font-semibold text-navy">1. Pick Academic Year &amp; Class</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="curr-session" required>
                Academic Year
              </Label>
              <Select
                id="curr-session"
                value={selectedSessionId || ''}
                onChange={(e) => handleScopeChange(onSelectSessionId, e.target.value)}
                required
              >
                {sessionsList.length === 0 ? <option value="">No academic years</option> : null}
                {sessionsList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.isActive ? ' (Active)' : ''}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="curr-class" required>
                Class
              </Label>
              <Select
                id="curr-class"
                value={selectedClassId || ''}
                onChange={(e) => handleScopeChange(onSelectClassId, e.target.value)}
                required
              >
                {classesList.length === 0 ? <option value="">No classes</option> : null}
                {classesList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassOptionLabel(c)}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {selectedSession && !selectedSession.isActive ? (
            <div
              role="status"
              className="flex flex-col gap-2 rounded-xl border border-fk-gold/60 bg-fk-gold/10 px-3.5 py-2.5 text-xs text-fk-ink sm:flex-row sm:items-center sm:justify-between"
            >
              <span>
                This academic year is inactive. Switch to the active year unless you are setting up
                a future/past year.
              </span>
              {activeSession && activeSession.id !== selectedSession.id ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleScopeChange(onSelectSessionId, activeSession.id)}
                  className="shrink-0 bg-fk-surface max-sm:min-h-[44px]"
                >
                  Use active year
                </Button>
              ) : null}
            </div>
          ) : null}

          {selectedSessionId && selectedClassId && classesList.length > 1 ? (
            <div className="flex flex-col gap-2 rounded-xl border border-line bg-cream/40 p-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="curr-copy-source">Copy subjects from another class</Label>
                <Select
                  id="curr-copy-source"
                  value={effectiveCopySourceId}
                  onChange={(e) => setCopySourceClassId(e.target.value)}
                  className="w-full sm:h-9 sm:max-w-sm"
                  disabled={copyBusy}
                >
                  <option value="">Select another class…</option>
                  {otherClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {formatClassOptionLabel(c)}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={copyBusy || !effectiveCopySourceId}
                onClick={handleCopySubjectsFromClass}
                className="shrink-0 max-sm:min-h-[44px]"
              >
                {copyBusy ? 'Copying…' : 'Copy Subjects'}
              </Button>
            </div>
          ) : null}
        </section>

        {actionError ? (
          <div className="px-4 pb-4 sm:px-5">
            <ErrorBanner title="Curriculum action error" message={actionError} />
          </div>
        ) : null}

        {selectedSessionId && selectedClassId ? (
          <section className="space-y-4 border-t border-line px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-navy">
                  2. Add Subjects to This Class
                </h3>
                <p className="text-xs text-fk-muted">
                  Select one or more subjects and optionally pick a teacher for each.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-sm:min-h-[44px]"
                aria-expanded={showCreateInline}
                onClick={() => {
                  setShowCreateInline((v) => !v);
                  setActionError('');
                }}
              >
                {showCreateInline ? 'Close New Subject Form' : '+ Create & Add New Subject'}
              </Button>
            </div>

            {showCreateInline ? (
              <form
                onSubmit={handleCreateAndAddInline}
                className="space-y-4 rounded-xl border border-line bg-cream/40 p-3.5"
              >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="curr-inline-sub-name" required>
                        Subject Name
                      </Label>
                      <Input
                        id="curr-inline-sub-name"
                        placeholder="Mathematics"
                        value={inlineName}
                        onChange={handleInlineNameChange}
                        required
                        maxLength={120}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="curr-inline-sub-code" required>
                        Short Code
                      </Label>
                      <Input
                        id="curr-inline-sub-code"
                        placeholder="MATH"
                        value={inlineCode}
                        onChange={(e) => {
                          setInlineCode(e.target.value);
                          setInlineCodeEdited(true);
                        }}
                        required
                        maxLength={40}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="curr-inline-sub-teacher">Teacher (optional)</Label>
                      <Select
                        id="curr-inline-sub-teacher"
                        value={inlineTeacherId}
                        onChange={(e) => setInlineTeacherId(e.target.value)}
                      >
                        <option value="">Assign teacher later</option>
                        {assignableTeachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.fullName}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="max-sm:min-h-[44px]"
                      disabled={inlineCreateBusy}
                      onClick={() => setShowCreateInline(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      className="max-sm:min-h-[44px]"
                      disabled={inlineCreateBusy || !inlineName.trim() || !inlineCode.trim()}
                    >
                      {inlineCreateBusy ? 'Saving…' : 'Create & Add Subject'}
                    </Button>
                  </div>
                </form>
              ) : null}

              {subjectsList.length === 0 ? (
                <div className="flex flex-col gap-3 rounded-xl border border-dashed border-line bg-cream/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-fk-ink">
                    No subjects created yet — add your subjects first, or create one right here.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onGoToStep?.('subjects')}
                    className="shrink-0 max-sm:min-h-[44px]"
                  >
                    Go to Subjects
                  </Button>
                </div>
              ) : unmappedSubjects.length === 0 ? (
                <div className="rounded-xl border border-line bg-cream/40 px-4 py-3 text-xs text-fk-muted">
                  All existing subjects are already added to this class. Use{' '}
                  <span className="font-medium text-navy">+ Create &amp; Add New Subject</span> if
                  you need another one.
                </div>
              ) : (
                <form onSubmit={handleAddSelectedSubjects} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        disabled={allUnmappedSelected || batchBusy}
                        onClick={handleSelectAllUnmapped}
                      >
                        Select all
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        disabled={activeCheckedIds.length === 0 || batchBusy}
                        onClick={handleClearUnmapped}
                      >
                        Clear
                      </Button>
                    </div>
                    <span className="text-xs text-fk-muted tabular-nums">
                      {activeCheckedIds.length} of {unmappedSubjects.length} selected
                    </span>
                  </div>

                  {!teachersLoading && assignableTeachers.length === 0 ? (
                    <p className="text-xs text-fk-muted">
                      No active teachers found yet.{' '}
                      <Link
                        href="/admin/teachers"
                        className="font-medium text-navy underline-offset-2 hover:underline"
                      >
                        Add active teachers in Teachers
                      </Link>
                      .
                    </p>
                  ) : null}

                  <div className="space-y-2">
                    {unmappedSubjects.map((sub) => {
                      const isChecked = Boolean(checkedSubjects[sub.id]);
                      const checkboxId = `curr-pick-${sub.id}`;

                      return (
                        <div
                          key={sub.id}
                          className="flex flex-col gap-2 rounded-xl border border-line bg-cream/40 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <label
                            htmlFor={checkboxId}
                            className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-medium text-fk-ink sm:min-h-[32px]"
                          >
                            <input
                              id={checkboxId}
                              type="checkbox"
                              checked={isChecked}
                              disabled={batchBusy}
                              onChange={() => toggleSubjectChecked(sub.id)}
                              className="h-4 w-4 rounded border-line text-navy focus:ring-gold/60"
                            />
                            <span>{sub.name}</span>
                            <Badge variant="default" className="font-mono text-[11px]">
                              {sub.code}
                            </Badge>
                          </label>

                          {isChecked ? (
                            <Select
                              value={batchTeachers[sub.id] || ''}
                              disabled={batchBusy}
                              onChange={(e) =>
                                setBatchTeachers((prev) => ({
                                  ...prev,
                                  [sub.id]: e.target.value,
                                }))
                              }
                              aria-label={`Assign teacher for ${sub.name}`}
                              className="w-full sm:h-8 sm:w-52"
                            >
                              <option value="">Assign teacher later</option>
                              {assignableTeachers.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.fullName}
                                </option>
                              ))}
                            </Select>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-col-reverse gap-2 border-t border-line pt-3 sm:flex-row sm:justify-end">
                    <Button
                      type="submit"
                      className="max-sm:min-h-[44px]"
                      disabled={activeCheckedIds.length === 0 || batchBusy}
                    >
                      {batchBusy ? 'Adding…' : 'Add Selected Subjects'}
                    </Button>
                  </div>
                </form>
              )}
          </section>
        ) : null}

        <section className="space-y-3 border-t border-line pt-4">
          <div className="px-4 sm:px-5">
            <h3 className="text-sm font-semibold text-navy">
              3. Subjects &amp; Teachers for This Class
            </h3>
          </div>

          {!selectedClassId || !selectedSessionId ? (
            <div className="px-4 pb-4 sm:px-5">
              <EmptyState
                variant="plain"
                title="Select academic year and class"
                description="Create at least one academic year and class first to configure subjects and teachers."
              />
            </div>
          ) : classSubjects?.loading ? (
            <div className="px-4 pb-4 sm:px-5">
              <LoadingSkeleton rows={3} />
            </div>
          ) : classSubjects?.errorMsg ? (
            <div className="px-4 pb-4 sm:px-5">
              <ErrorBanner
                title="Could not load class subjects"
                message={classSubjects.errorMsg}
                onRetry={classSubjects.reload}
              />
            </div>
          ) : mappedList.length === 0 ? (
            <div className="px-4 pb-4 sm:px-5">
              <EmptyState
                variant="plain"
                title="No subjects added to this class yet"
                description="Add subjects above to enable period attendance, exams, and timetable slots for this class."
              />
            </div>
          ) : (
            <div className="space-y-3">
              {curriculumAssignments?.errorMsg ? (
                <div className="px-4 sm:px-5">
                  <ErrorBanner
                    title="Could not load teacher assignments"
                    message={curriculumAssignments.errorMsg}
                    onRetry={curriculumAssignments.reload}
                  />
                </div>
              ) : null}

              {!teachersLoading && assignableTeachers.length === 0 ? (
                <p className="px-4 text-xs text-fk-muted sm:px-5">
                  No active teachers available to assign.{' '}
                  <Link
                    href="/admin/teachers"
                    className="font-medium text-navy underline-offset-2 hover:underline"
                  >
                    Add active teachers in Teachers
                  </Link>
                  .
                </p>
              ) : null}

              <div className="hidden lg:block">
                <Table variant="plain">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-5">Sl No</TableHead>
                      <TableHead>Code</TableHead>
                      <TableHead>Subject</TableHead>
                      <TableHead>Assigned Teacher(s)</TableHead>
                      <TableHead className="pr-5 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {mappedList.map((m, i) => {
                      const subjectAssignments = assignmentsBySubjectId.get(m.subjectId) || [];
                      const primaryAssignment = subjectAssignments[0] || null;
                      const isEditingTeacher =
                        editingTeacherState?.scopeKey === scopeKey &&
                        editingTeacherState?.subjectId === m.subjectId;
                      const isReplaceMode =
                        isEditingTeacher && editingTeacherState?.mode === 'replace';
                      const replacingAssignment = isReplaceMode
                        ? editingTeacherState?.replacingAssignment || primaryAssignment
                        : null;
                      const selectedTeacherId =
                        rowTeacherSelections[m.subjectId] ??
                        (isReplaceMode ? replacingAssignment?.teacherProfileId : '') ??
                        '';
                      const busy = teacherBusySubject === m.subjectId;

                      return (
                        <TableRow key={m.id}>
                          <TableCell className="whitespace-nowrap pl-5 text-fk-muted tabular-nums">
                            {i + 1}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-fk-muted">
                            {m.subjectCode || '—'}
                          </TableCell>
                          <TableCell className="font-medium text-fk-ink">
                            {m.subjectName || m.subjectId}
                          </TableCell>
                          <TableCell className="text-fk-muted">
                            {teachersStillLoading ? (
                              <span className="text-xs text-fk-muted">Loading…</span>
                            ) : subjectAssignments.length > 0 && !isEditingTeacher ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {subjectAssignments.map((a) => {
                                  const teacherLabel =
                                    a.teacherName ||
                                    teacherNameById.get(a.teacherProfileId) ||
                                    a.teacherProfileId;
                                  const isRemovingThis = removingAssignmentId === a.id;

                                  return (
                                    <span
                                      key={a.id}
                                      className="inline-flex items-center gap-1 rounded-full border border-line bg-cream-2 px-2.5 py-0.5 text-xs font-medium text-navy"
                                    >
                                      <span>{teacherLabel}</span>
                                      <button
                                        type="button"
                                        disabled={isRemovingThis || busy}
                                        onClick={() =>
                                          handleRemoveTeacherAssignment(
                                            a,
                                            m.subjectName || m.subjectId
                                          )
                                        }
                                        aria-label={`Remove ${teacherLabel} from ${
                                          m.subjectName || m.subjectId
                                        }`}
                                        title={`Remove ${teacherLabel}`}
                                        className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-fk-muted transition hover:bg-fk-danger/10 hover:text-fk-danger disabled:opacity-50"
                                      >
                                        ×
                                      </button>
                                    </span>
                                  );
                                })}

                                {subjectAssignments.length === 1 ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setRowTeacherSelections((prev) => ({
                                        ...prev,
                                        [m.subjectId]: primaryAssignment.teacherProfileId,
                                      }));
                                      setEditingTeacherState({
                                        scopeKey,
                                        subjectId: m.subjectId,
                                        mode: 'replace',
                                        replacingAssignment: primaryAssignment,
                                      });
                                    }}
                                  >
                                    Edit
                                  </Button>
                                ) : null}

                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setRowTeacherSelections((prev) => ({
                                      ...prev,
                                      [m.subjectId]: '',
                                    }));
                                    setEditingTeacherState({
                                      scopeKey,
                                      subjectId: m.subjectId,
                                      mode: 'add',
                                      replacingAssignment: null,
                                    });
                                  }}
                                >
                                  + Assign Teacher
                                </Button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <Select
                                  className="h-8 w-44"
                                  value={selectedTeacherId}
                                  disabled={busy}
                                  onChange={(e) =>
                                    setRowTeacherSelections((prev) => ({
                                      ...prev,
                                      [m.subjectId]: e.target.value,
                                    }))
                                  }
                                  aria-label={`Select teacher for ${m.subjectName || m.subjectId}`}
                                >
                                  <option value="">Select teacher…</option>
                                  {assignableTeachers.map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.fullName}
                                    </option>
                                  ))}
                                </Select>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={busy || !selectedTeacherId}
                                  onClick={() =>
                                    handleSaveTeacherToSubject(m.subjectId, replacingAssignment)
                                  }
                                >
                                  {busy ? 'Saving…' : isReplaceMode ? 'Save' : 'Assign'}
                                </Button>
                                {isEditingTeacher ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={busy}
                                    onClick={() => setEditingTeacherState(null)}
                                  >
                                    Cancel
                                  </Button>
                                ) : null}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="pr-5 text-right">
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              disabled={removingKey === (m.id || m.subjectId)}
                              onClick={() => {
                                setRemoveDialogError('');
                                setPendingRemoval(m);
                              }}
                            >
                              {removingKey === (m.id || m.subjectId) ? 'Removing…' : 'Remove'}
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-2.5 px-4 pb-4 sm:px-5 lg:hidden">
                {mappedList.map((m) => {
                  const subjectAssignments = assignmentsBySubjectId.get(m.subjectId) || [];
                  const primaryAssignment = subjectAssignments[0] || null;
                  const isEditingTeacher =
                    editingTeacherState?.scopeKey === scopeKey &&
                    editingTeacherState?.subjectId === m.subjectId;
                  const isReplaceMode =
                    isEditingTeacher && editingTeacherState?.mode === 'replace';
                  const replacingAssignment = isReplaceMode
                    ? editingTeacherState?.replacingAssignment || primaryAssignment
                    : null;
                  const selectedTeacherId =
                    rowTeacherSelections[m.subjectId] ??
                    (isReplaceMode ? replacingAssignment?.teacherProfileId : '') ??
                    '';
                  const busy = teacherBusySubject === m.subjectId;

                  return (
                    <div
                      key={m.id}
                      className="space-y-3 rounded-xl border border-line bg-cream/40 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-navy">
                            {m.subjectName || m.subjectId}
                          </p>
                          <p className="mt-0.5 font-mono text-xs text-fk-muted">
                            {m.subjectCode || '—'}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="shrink-0 max-sm:min-h-[44px]"
                          disabled={removingKey === (m.id || m.subjectId)}
                          onClick={() => {
                            setRemoveDialogError('');
                            setPendingRemoval(m);
                          }}
                        >
                          {removingKey === (m.id || m.subjectId) ? 'Removing…' : 'Remove'}
                        </Button>
                      </div>

                      {teachersStillLoading ? (
                        <p className="text-xs text-fk-muted">Loading teachers…</p>
                      ) : subjectAssignments.length > 0 && !isEditingTeacher ? (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {subjectAssignments.map((a) => {
                              const teacherLabel =
                                a.teacherName ||
                                teacherNameById.get(a.teacherProfileId) ||
                                a.teacherProfileId;
                              const isRemovingThis = removingAssignmentId === a.id;

                              return (
                                <span
                                  key={a.id}
                                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1 text-xs font-medium text-navy"
                                >
                                  <span>{teacherLabel}</span>
                                  <button
                                    type="button"
                                    disabled={isRemovingThis || busy}
                                    onClick={() =>
                                      handleRemoveTeacherAssignment(
                                        a,
                                        m.subjectName || m.subjectId
                                      )
                                    }
                                    aria-label={`Remove ${teacherLabel} from ${
                                      m.subjectName || m.subjectId
                                    }`}
                                    className="inline-flex h-6 w-6 items-center justify-center rounded-full text-fk-muted transition hover:bg-fk-danger/10 hover:text-fk-danger disabled:opacity-50"
                                  >
                                    ×
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {subjectAssignments.length === 1 ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="max-sm:min-h-[44px]"
                                onClick={() => {
                                  setRowTeacherSelections((prev) => ({
                                    ...prev,
                                    [m.subjectId]: primaryAssignment.teacherProfileId,
                                  }));
                                  setEditingTeacherState({
                                    scopeKey,
                                    subjectId: m.subjectId,
                                    mode: 'replace',
                                    replacingAssignment: primaryAssignment,
                                  });
                                }}
                              >
                                Edit Teacher
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="max-sm:min-h-[44px]"
                              onClick={() => {
                                setRowTeacherSelections((prev) => ({
                                  ...prev,
                                  [m.subjectId]: '',
                                }));
                                setEditingTeacherState({
                                  scopeKey,
                                  subjectId: m.subjectId,
                                  mode: 'add',
                                  replacingAssignment: null,
                                });
                              }}
                            >
                              + Assign Teacher
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <Select
                            className="w-full sm:h-9 sm:flex-1"
                            value={selectedTeacherId}
                            disabled={busy}
                            onChange={(e) =>
                              setRowTeacherSelections((prev) => ({
                                ...prev,
                                [m.subjectId]: e.target.value,
                              }))
                            }
                            aria-label={`Select teacher for ${m.subjectName || m.subjectId}`}
                          >
                            <option value="">Select teacher…</option>
                            {assignableTeachers.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.fullName}
                              </option>
                            ))}
                          </Select>
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="flex-1 max-sm:min-h-[44px] sm:flex-none"
                              disabled={busy || !selectedTeacherId}
                              onClick={() =>
                                handleSaveTeacherToSubject(m.subjectId, replacingAssignment)
                              }
                            >
                              {busy ? 'Saving…' : isReplaceMode ? 'Save' : 'Assign'}
                            </Button>
                            {isEditingTeacher ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="max-sm:min-h-[44px]"
                                disabled={busy}
                                onClick={() => setEditingTeacherState(null)}
                              >
                                Cancel
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </CardContent>

      <Dialog
        open={Boolean(pendingRemoval)}
        onClose={() => {
          if (!removingKey) {
            setPendingRemoval(null);
            setRemoveDialogError('');
          }
        }}
        title="Remove subject from class?"
        titleClassName="text-base"
        description={
          pendingRemoval
            ? `Remove ${
                pendingRemoval.subjectName || 'this subject'
              } from this class for the selected academic year.`
            : undefined
        }
      >
        <div className="space-y-4">
          {removeDialogError ? (
            <ErrorBanner title="Could not remove subject" message={removeDialogError} />
          ) : null}
          <p className="text-sm text-fk-muted">
            Historical exam marks and past attendance records remain safe and will not be deleted.
          </p>
          <div className={FORM_FOOTER}>
            <Button
              type="button"
              variant="outline"
              disabled={Boolean(removingKey)}
              onClick={() => {
                setPendingRemoval(null);
                setRemoveDialogError('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={Boolean(removingKey)}
              onClick={() => handleConfirmRemoveClassSubject(pendingRemoval)}
            >
              {removingKey ? 'Removing…' : 'Remove Subject'}
            </Button>
          </div>
        </div>
      </Dialog>
    </Card>
  );
}
