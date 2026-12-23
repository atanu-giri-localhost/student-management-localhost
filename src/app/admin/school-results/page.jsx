'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import {
  formatMarkValue,
  formatPercentage,
  formatSchoolClassLabel,
  SCHOOL_RESULT_TERM_OPTIONS,
  SchoolResultDetailDialog,
  SchoolResultsView,
} from '@/components/performance/school-results-view';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { PlusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const MAX_SUBJECTS = 20;

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:items-center sm:justify-between';

function formatClassOption(cls) {
  if (!cls) return '—';
  return cls.section ? `${cls.name} - ${cls.section}` : cls.name;
}

function makeSubjectRow(key, overrides = {}) {
  return {
    key,
    subjectName: '',
    maxMarks: '100',
    marksObtained: '',
    isAbsent: false,
    remarks: '',
    ...overrides,
  };
}

function buildInitialFormState(mode, initialItem, sessions, classes) {
  if (mode === 'edit' && initialItem) {
    const initialSubjects =
      Array.isArray(initialItem.subjects) && initialItem.subjects.length > 0
        ? initialItem.subjects.map((subject, idx) =>
            makeSubjectRow(`subj-${idx}-${subject.id || idx}`, {
              subjectName: subject.subjectName || '',
              maxMarks:
                subject.maxMarks === null || subject.maxMarks === undefined
                  ? ''
                  : String(subject.maxMarks),
              marksObtained:
                subject.isAbsent || subject.marksObtained === null || subject.marksObtained === undefined
                  ? ''
                  : String(subject.marksObtained),
              isAbsent: Boolean(subject.isAbsent),
              remarks: subject.remarks || '',
            })
          )
        : [makeSubjectRow('subj-0')];

    return {
      academicSessionId: initialItem.academicSessionId || '',
      classId: initialItem.classId || '',
      studentId: initialItem.studentId || '',
      schoolName: initialItem.schoolName || '',
      examName: initialItem.examName || '',
      termType: initialItem.termType || 'UNIT_TEST',
      examDate: initialItem.examDate || '',
      gradeLabel: initialItem.gradeLabel || '',
      remarks: initialItem.remarks || '',
      subjects: initialSubjects,
    };
  }

  const activeSession = sessions.find((s) => s.isActive) || sessions[0];
  const defaultClass = classes[0];

  return {
    academicSessionId: activeSession?.id || '',
    classId: defaultClass?.id || '',
    studentId: '',
    schoolName: '',
    examName: '',
    termType: 'UNIT_TEST',
    examDate: '',
    gradeLabel: '',
    remarks: '',
    subjects: [makeSubjectRow('subj-0')],
  };
}

function computePreviewTotals(subjects) {
  let totalObtained = 0;
  let totalMax = 0;
  let hasValidMax = false;

  for (const row of subjects) {
    const maxVal = Number(row.maxMarks);
    if (row.maxMarks !== '' && Number.isFinite(maxVal) && maxVal > 0) {
      totalMax += maxVal;
      hasValidMax = true;
    }
    if (!row.isAbsent && row.marksObtained !== '') {
      const obtainedVal = Number(row.marksObtained);
      if (Number.isFinite(obtainedVal) && obtainedVal >= 0) {
        totalObtained += obtainedVal;
      }
    }
  }

  const roundedObtained = Math.round(totalObtained * 100) / 100;
  const roundedMax = Math.round(totalMax * 100) / 100;
  const percentage =
    hasValidMax && roundedMax > 0
      ? Math.min(100, Math.max(0, Math.round((roundedObtained / roundedMax) * 10000) / 100))
      : null;

  return { totalObtained: roundedObtained, totalMax: roundedMax, percentage };
}

function validateSchoolResultForm(form, isEdit) {
  if (!isEdit) {
    if (!form.academicSessionId) return 'Select an academic session.';
    if (!form.classId) return 'Select a class.';
    if (!form.studentId) return 'Select a student.';
  }

  const examName = form.examName.trim();
  if (examName.length < 2) return 'Exam name must be at least 2 characters.';
  if (examName.length > 120) return 'Exam name must be at most 120 characters.';
  if (!form.termType) return 'Select an exam term type.';

  if (form.schoolName.trim().length > 160) {
    return 'School name must be at most 160 characters.';
  }
  if (form.gradeLabel.trim().length > 20) {
    return 'Grade label must be at most 20 characters.';
  }
  if (form.remarks.trim().length > 500) {
    return 'Remarks must be at most 500 characters.';
  }

  if (!Array.isArray(form.subjects) || form.subjects.length === 0) {
    return 'Add at least one subject.';
  }
  if (form.subjects.length > MAX_SUBJECTS) {
    return `At most ${MAX_SUBJECTS} subjects are allowed.`;
  }

  const seenSubjects = new Set();
  for (let i = 0; i < form.subjects.length; i += 1) {
    const row = form.subjects[i];
    const rowNum = i + 1;
    const name = row.subjectName.trim();
    if (!name) return `Subject name is required for row ${rowNum}.`;
    if (name.length > 80) return `Subject name in row ${rowNum} must be at most 80 characters.`;

    const key = name.toLowerCase();
    if (seenSubjects.has(key)) {
      return `Duplicate subject "${name}". Each subject must be unique.`;
    }
    seenSubjects.add(key);

    if (row.maxMarks === '') return `Max marks is required for "${name}".`;
    const maxVal = Number(row.maxMarks);
    if (!Number.isFinite(maxVal) || maxVal <= 0) {
      return `Max marks for "${name}" must be greater than 0.`;
    }

    if (!row.isAbsent) {
      if (row.marksObtained === '') {
        return `Marks obtained is required for "${name}" (or mark Absent).`;
      }
      const obtainedVal = Number(row.marksObtained);
      if (!Number.isFinite(obtainedVal) || obtainedVal < 0) {
        return `Marks obtained for "${name}" cannot be negative.`;
      }
      if (obtainedVal > maxVal) {
        return `Marks obtained for "${name}" cannot exceed max marks (${maxVal}).`;
      }
    }

    if (row.remarks.trim().length > 200) {
      return `Remarks for "${name}" must be at most 200 characters.`;
    }
  }

  return '';
}

function SchoolResultFormDialog({
  mode,
  initialItem,
  sessions,
  classes,
  onClose,
  onSaved,
  onDeleted,
}) {
  const isEdit = mode === 'edit' && Boolean(initialItem);
  const nextRowKeyRef = useRef(isEdit ? (initialItem?.subjects?.length || 1) + 1 : 2);
  const subjectListId = useId();

  const [form, setForm] = useState(() =>
    buildInitialFormState(mode, initialItem, sessions, classes)
  );
  const [validationMsg, setValidationMsg] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const [students, setStudents] = useState([]);
  const [studentsTotal, setStudentsTotal] = useState(0);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');

  const [subjectSuggestions, setSubjectSuggestions] = useState([]);

  const saveApi = useApiSubmit(isEdit ? 'PATCH' : 'POST');
  const deleteApi = useApiSubmit('DELETE');
  const isBusy = saveApi.loading || deleteApi.loading;

  useEffect(() => {
    if (isEdit || !form.academicSessionId || !form.classId) {
      return undefined;
    }

    let cancelled = false;
    async function loadStudents() {
      setStudentsLoading(true);
      setStudentsError('');
      try {
        const params = new URLSearchParams({
          academicSessionId: form.academicSessionId,
          classId: form.classId,
          page: '1',
          pageSize: '100',
        });
        const res = await apiFetch(`/api/v1/students?${params.toString()}`);
        if (!cancelled) {
          const rows = Array.isArray(res?.data) ? res.data : [];
          setStudents(rows);
          setStudentsTotal(res?.pagination?.total ?? rows.length);
        }
      } catch (err) {
        if (!cancelled) {
          setStudents([]);
          setStudentsTotal(0);
          setStudentsError(err?.message || 'Unable to load students for the selected class.');
        }
      } finally {
        if (!cancelled) {
          setStudentsLoading(false);
        }
      }
    }

    loadStudents();
    return () => {
      cancelled = true;
    };
  }, [isEdit, form.academicSessionId, form.classId]);

  useEffect(() => {
    if (!form.classId) {
      return undefined;
    }

    let cancelled = false;
    async function loadSubjectSuggestions() {
      try {
        const query = form.academicSessionId
          ? `?academicSessionId=${encodeURIComponent(form.academicSessionId)}`
          : '';
        const res = await apiFetch(
          `/api/v1/classes/${encodeURIComponent(form.classId)}/subjects${query}`
        );
        if (!cancelled) {
          const list = Array.isArray(res?.data) ? res.data : [];
          const names = [...new Set(list.map((s) => s.subjectName).filter(Boolean))];
          setSubjectSuggestions(names);
        }
      } catch {
        if (!cancelled) {
          setSubjectSuggestions([]);
        }
      }
    }

    loadSubjectSuggestions();
    return () => {
      cancelled = true;
    };
  }, [form.classId, form.academicSessionId]);

  const preview = useMemo(() => computePreviewTotals(form.subjects), [form.subjects]);

  function updateField(field, value) {
    setValidationMsg('');
    setForm((prev) => {
      if (field === 'academicSessionId' || field === 'classId') {
        return { ...prev, [field]: value, studentId: '' };
      }
      return { ...prev, [field]: value };
    });
  }

  function updateSubject(index, patch) {
    setValidationMsg('');
    setForm((prev) => ({
      ...prev,
      subjects: prev.subjects.map((row, idx) => {
        if (idx !== index) return row;
        const next = { ...row, ...patch };
        if (patch.isAbsent === true) {
          next.marksObtained = '';
        }
        return next;
      }),
    }));
  }

  function addSubjectRow() {
    if (form.subjects.length >= MAX_SUBJECTS) return;
    const key = `subj-${nextRowKeyRef.current}`;
    nextRowKeyRef.current += 1;
    setForm((prev) => ({
      ...prev,
      subjects: [...prev.subjects, makeSubjectRow(key)],
    }));
  }

  function removeSubjectRow(index) {
    if (form.subjects.length <= 1) return;
    setValidationMsg('');
    setForm((prev) => ({
      ...prev,
      subjects: prev.subjects.filter((_, idx) => idx !== index),
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const errorText = validateSchoolResultForm(form, isEdit);
    if (errorText) {
      setValidationMsg(errorText);
      return;
    }

    setValidationMsg('');

    const subjectsPayload = form.subjects.map((row) => ({
      subjectName: row.subjectName.trim(),
      isAbsent: Boolean(row.isAbsent),
      marksObtained: row.isAbsent ? null : Number(row.marksObtained),
      maxMarks: Number(row.maxMarks),
      remarks: row.remarks.trim() || null,
    }));

    const sharedFields = {
      schoolName: form.schoolName.trim() || null,
      examName: form.examName.trim(),
      termType: form.termType,
      examDate: form.examDate || null,
      gradeLabel: form.gradeLabel.trim() || null,
      remarks: form.remarks.trim() || null,
      subjects: subjectsPayload,
    };

    try {
      if (isEdit) {
        await saveApi.submit(`/api/v1/school-results/${initialItem.id}`, sharedFields);
        onSaved?.(`Updated school result "${sharedFields.examName}".`);
      } else {
        await saveApi.submit('/api/v1/school-results', {
          academicSessionId: form.academicSessionId,
          classId: form.classId,
          studentId: form.studentId,
          ...sharedFields,
        });
        onSaved?.(`Added school result "${sharedFields.examName}".`);
      }
      onClose();
    } catch {
      /* inline error rendered below */
    }
  }

  async function handleConfirmDelete() {
    if (!isEdit) return;
    setValidationMsg('');
    try {
      await deleteApi.submit(`/api/v1/school-results/${initialItem.id}`);
      onDeleted?.(`Deleted school result "${initialItem.examName}".`);
      onClose();
    } catch {
      /* inline error rendered below */
    }
  }

  const inlineError = validationMsg || saveApi.errorMsg || deleteApi.errorMsg;

  return (
    <Dialog
      open
      onClose={isBusy ? undefined : onClose}
      className="max-w-2xl"
      title={isEdit ? 'Edit School Result' : 'Add School Result'}
      titleClassName="text-base"
      description={
        isEdit
          ? 'Session, class, and student are locked. Totals and percentage are recalculated on save.'
          : 'Record external school exam marks for an enrolled student.'
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {inlineError ? <ErrorBanner title="Could not save school result" message={inlineError} /> : null}
        {studentsError ? <ErrorBanner title="Student lookup failed" message={studentsError} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Student &amp; Examination</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sr-session" required>
                Academic Session
              </Label>
              <Select
                id="sr-session"
                value={form.academicSessionId}
                onChange={(e) => updateField('academicSessionId', e.target.value)}
                disabled={isEdit || isBusy}
                required
              >
                {sessions.length === 0 ? <option value="">No sessions available</option> : null}
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.isActive ? ' (Active)' : ''}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sr-class" required>
                Class
              </Label>
              <Select
                id="sr-class"
                value={form.classId}
                onChange={(e) => updateField('classId', e.target.value)}
                disabled={isEdit || isBusy}
                required
              >
                <option value="">Select class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassOption(c)}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="sr-student" required>
                Student
              </Label>
              {isEdit ? (
                <Select id="sr-student" value={form.studentId} disabled>
                  <option value={form.studentId}>
                    {initialItem.studentName || 'Student'}
                    {initialItem.admissionNumber ? ` (${initialItem.admissionNumber})` : ''}
                  </option>
                </Select>
              ) : (
                <>
                  <Select
                    id="sr-student"
                    value={form.studentId}
                    onChange={(e) => updateField('studentId', e.target.value)}
                    disabled={isBusy || studentsLoading || !form.academicSessionId || !form.classId}
                    required
                  >
                    <option value="">
                      {studentsLoading
                        ? 'Loading students…'
                        : !form.academicSessionId || !form.classId
                          ? 'Select session and class first'
                          : students.length === 0
                            ? 'No enrolled students found'
                            : 'Select student'}
                    </option>
                    {students.map((student) => (
                      <option key={student.id} value={student.id}>
                        {student.fullName} ({student.admissionNumber}
                        {student.rollNumber ? ` · Roll ${student.rollNumber}` : ''})
                      </option>
                    ))}
                  </Select>
                  {studentsTotal > students.length ? (
                    <p className="text-[11px] text-fk-muted">
                      Showing first {students.length} of {studentsTotal} enrolled students.
                    </p>
                  ) : null}
                </>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sr-exam-name" required>
                Exam Name
              </Label>
              <Input
                id="sr-exam-name"
                maxLength={120}
                value={form.examName}
                onChange={(e) => updateField('examName', e.target.value)}
                placeholder="e.g., Half Yearly Examination"
                disabled={isBusy}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sr-term-type" required>
                Term Type
              </Label>
              <Select
                id="sr-term-type"
                value={form.termType}
                onChange={(e) => updateField('termType', e.target.value)}
                disabled={isBusy}
                required
              >
                {SCHOOL_RESULT_TERM_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sr-school-name">School Name</Label>
              <Input
                id="sr-school-name"
                maxLength={160}
                value={form.schoolName}
                onChange={(e) => updateField('schoolName', e.target.value)}
                placeholder="e.g., St. Xavier's High School"
                disabled={isBusy}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="sr-exam-date">Exam Date</Label>
                {form.examDate ? (
                  <button
                    type="button"
                    onClick={() => updateField('examDate', '')}
                    disabled={isBusy}
                    className="text-[11px] font-medium text-fk-muted hover:text-fk-ink"
                  >
                    Clear date
                  </button>
                ) : null}
              </div>
              <Input
                id="sr-exam-date"
                type="date"
                value={form.examDate}
                onChange={(e) => updateField('examDate', e.target.value)}
                placeholder="Select date (optional)"
                disabled={isBusy}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="sr-grade">Grade Label</Label>
              <Input
                id="sr-grade"
                maxLength={20}
                value={form.gradeLabel}
                onChange={(e) => updateField('gradeLabel', e.target.value)}
                placeholder="Auto from grading scale if blank"
                disabled={isBusy}
              />
            </div>
          </div>
        </section>

        <section className="space-y-3 border-t border-fk-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-fk-ink">
                Subject Marks ({form.subjects.length}/{MAX_SUBJECTS})
              </h3>
              <p className="text-xs text-fk-muted">
                Suggestions come from coaching subjects; you can type any school subject name.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addSubjectRow}
              disabled={isBusy || form.subjects.length >= MAX_SUBJECTS}
            >
              + Add Subject
            </Button>
          </div>

          <datalist id={subjectListId}>
            {subjectSuggestions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>

          <div className="space-y-3">
            {form.subjects.map((row, index) => (
              <div
                key={row.key}
                className="space-y-2.5 rounded-xl border border-fk-border bg-fk-canvas/40 p-3"
              >
                <div className="grid gap-2.5 sm:grid-cols-12">
                  <div className="space-y-1 sm:col-span-6">
                    <Label htmlFor={`sr-subj-name-${row.key}`} required>
                      Subject {index + 1}
                    </Label>
                    <Input
                      id={`sr-subj-name-${row.key}`}
                      list={subjectListId}
                      maxLength={80}
                      value={row.subjectName}
                      onChange={(e) => updateSubject(index, { subjectName: e.target.value })}
                      placeholder="e.g., Mathematics"
                      disabled={isBusy}
                      className="h-9"
                      required
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <Label htmlFor={`sr-subj-marks-${row.key}`} required={!row.isAbsent}>
                      Marks
                    </Label>
                    <Input
                      id={`sr-subj-marks-${row.key}`}
                      type="number"
                      min="0"
                      step="any"
                      value={row.marksObtained}
                      onChange={(e) => updateSubject(index, { marksObtained: e.target.value })}
                      placeholder={row.isAbsent ? 'AB' : '0'}
                      disabled={isBusy || row.isAbsent}
                      className="h-9 font-mono"
                      required={!row.isAbsent}
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <Label htmlFor={`sr-subj-max-${row.key}`} required>
                      Max
                    </Label>
                    <Input
                      id={`sr-subj-max-${row.key}`}
                      type="number"
                      min="0.5"
                      step="any"
                      value={row.maxMarks}
                      onChange={(e) => updateSubject(index, { maxMarks: e.target.value })}
                      placeholder="100"
                      disabled={isBusy}
                      className="h-9 font-mono"
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-fk-ink">
                    <input
                      type="checkbox"
                      checked={row.isAbsent}
                      onChange={(e) => updateSubject(index, { isAbsent: e.target.checked })}
                      disabled={isBusy}
                      className="h-4 w-4 rounded border-input-border accent-fk-blue"
                    />
                    Absent
                  </label>
                  <Input
                    maxLength={200}
                    value={row.remarks}
                    onChange={(e) => updateSubject(index, { remarks: e.target.value })}
                    placeholder="Subject remark (optional)"
                    aria-label={`Remarks for subject ${index + 1}`}
                    disabled={isBusy}
                    className="h-8 text-xs sm:flex-1"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeSubjectRow(index)}
                    disabled={isBusy || form.subjects.length <= 1}
                    aria-label={`Remove subject ${index + 1}`}
                    className="h-8 shrink-0 self-end text-fk-danger hover:bg-fk-danger/10 hover:text-fk-danger sm:self-auto"
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-fk-border bg-fk-surface px-3.5 py-2.5 text-xs">
            <span className="font-medium text-fk-muted">
              Live preview (final values computed by server on save):
            </span>
            <div className="flex items-center gap-3 font-mono font-semibold tabular-nums text-fk-ink">
              <span>
                Total: {formatMarkValue(preview.totalObtained)} / {formatMarkValue(preview.totalMax)}
              </span>
              <span className="text-fk-blue">
                {preview.percentage === null ? '—' : formatPercentage(preview.percentage)}
              </span>
            </div>
          </div>
        </section>

        <section className="space-y-1.5 border-t border-fk-border pt-4">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="sr-remarks">Overall Remarks</Label>
            <span className="text-[11px] tabular-nums text-fk-muted">{form.remarks.length}/500</span>
          </div>
          <Textarea
            id="sr-remarks"
            rows={2}
            maxLength={500}
            value={form.remarks}
            onChange={(e) => updateField('remarks', e.target.value)}
            placeholder="Optional summary remark from report card…"
            disabled={isBusy}
          />
        </section>

        {isEdit && confirmingDelete ? (
          <div
            role="alert"
            className="space-y-3 rounded-xl border border-fk-danger bg-fk-danger/10 p-3.5 text-xs text-fk-danger"
          >
            <p className="font-semibold">
              Delete school result &ldquo;{initialItem.examName}&rdquo; for{' '}
              {initialItem.studentName || 'this student'}? This cannot be undone.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmingDelete(false)}
                disabled={deleteApi.loading}
              >
                Cancel Delete
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleConfirmDelete}
                disabled={deleteApi.loading}
              >
                {deleteApi.loading ? 'Deleting…' : 'Confirm Delete'}
              </Button>
            </div>
          </div>
        ) : null}

        <div className={FORM_FOOTER}>
          <div>
            {isEdit && !confirmingDelete ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setValidationMsg('');
                  setConfirmingDelete(true);
                }}
                disabled={isBusy}
                className="text-fk-danger hover:bg-fk-danger/10 hover:text-fk-danger"
              >
                Delete Result
              </Button>
            ) : null}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose} disabled={isBusy}>
              Cancel
            </Button>
            <Button type="submit" disabled={isBusy}>
              {saveApi.loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Save School Result'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

function AdminSchoolResultDetailDialog({ item, onClose, onEdit, onDeleted }) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const deleteApi = useApiSubmit('DELETE');

  async function handleDelete() {
    try {
      await deleteApi.submit(`/api/v1/school-results/${item.id}`);
      onDeleted?.(`Deleted school result "${item.examName}".`);
    } catch {
      /* error shown inline inside dialog */
    }
  }

  return (
    <SchoolResultDetailDialog
      item={item}
      showStudent
      onClose={deleteApi.loading ? undefined : onClose}
      topBanner={
        deleteApi.errorMsg ? (
          <ErrorBanner title="Delete failed" message={deleteApi.errorMsg} />
        ) : null
      }
      extraBody={
        confirmingDelete ? (
          <div
            role="alert"
            className="space-y-3 rounded-xl border border-fk-danger bg-fk-danger/10 p-3.5 text-xs text-fk-danger"
          >
            <p className="font-semibold">
              Delete &ldquo;{item.examName}&rdquo; for {item.studentName || 'this student'} (
              {formatSchoolClassLabel(item)})? This cannot be undone.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmingDelete(false)}
                disabled={deleteApi.loading}
              >
                Cancel Delete
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleDelete}
                disabled={deleteApi.loading}
              >
                {deleteApi.loading ? 'Deleting…' : 'Confirm Delete'}
              </Button>
            </div>
          </div>
        ) : null
      }
      footerActions={
        <>
          <Button
            type="button"
            size="sm"
            onClick={() => onEdit(item)}
            disabled={deleteApi.loading}
          >
            Edit Result
          </Button>
          {!confirmingDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmingDelete(true)}
              disabled={deleteApi.loading}
              className="text-fk-danger hover:bg-fk-danger/10 hover:text-fk-danger"
            >
              Delete
            </Button>
          ) : null}
        </>
      }
    />
  );
}

export default function AdminSchoolResultsPage() {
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

  const [sessions, setSessions] = useState([]);
  const [classes, setClasses] = useState([]);

  const [sessionFilter, setSessionFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [termFilter, setTermFilter] = useState('');

  const [detailItem, setDetailItem] = useState(null);
  const [formModal, setFormModal] = useState(null);
  const { toast, showToast, clearToast } = useToastState();

  useEffect(() => {
    if (!sessionData || !isAuthorized) return undefined;

    let cancelled = false;
    async function loadReferenceData() {
      try {
        const [sessRes, clsRes] = await Promise.all([
          apiFetch('/api/v1/academic-sessions?page=1&pageSize=100'),
          apiFetch('/api/v1/classes?page=1&pageSize=100'),
        ]);
        if (!cancelled) {
          setSessions(Array.isArray(sessRes?.data) ? sessRes.data : []);
          setClasses(Array.isArray(clsRes?.data) ? clsRes.data : []);
        }
      } catch {
        if (!cancelled) {
          setSessions([]);
          setClasses([]);
        }
      }
    }

    loadReferenceData();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized]);

  const list = usePaginatedList(isAuthorized ? '/api/v1/school-results' : null, {
    search: true,
    pageSize: 20,
    filters: {
      academicSessionId: sessionFilter,
      classId: classFilter,
      termType: termFilter,
    },
  });

  const items = list.data;
  const activeFilterCount =
    (sessionFilter ? 1 : 0) +
    (classFilter ? 1 : 0) +
    (termFilter ? 1 : 0) +
    (list.searchInput.trim() ? 1 : 0);

  const pageAvgPercentage = useMemo(() => {
    if (!Array.isArray(items) || items.length === 0) return null;
    const sum = items.reduce((acc, item) => acc + (Number(item.percentage) || 0), 0);
    return Math.round((sum / items.length) * 100) / 100;
  }, [items]);

  const activeSessionName = useMemo(
    () => sessions.find((s) => s.isActive)?.name || '—',
    [sessions]
  );

  const anyDialogOpen = Boolean(detailItem || formModal);

  function handleClearFilters() {
    setSessionFilter('');
    setClassFilter('');
    setTermFilter('');
    list.setSearchInput('');
  }

  function handleOpenCreate() {
    setDetailItem(null);
    setFormModal({ mode: 'create', item: null, key: `create-${Date.now()}` });
  }

  function handleOpenEdit(item) {
    setDetailItem(null);
    setFormModal({ mode: 'edit', item, key: `edit-${item.id}-${Date.now()}` });
  }

  function handleSaved(message) {
    showToast({ variant: 'success', title: 'Saved', message });
    list.reload();
  }

  function handleDeleted(message) {
    showToast({ variant: 'success', title: 'Deleted', message });
    setDetailItem(null);
    list.reload();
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

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="School Results"
      activePath="/admin/school-results"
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
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
        restrictedMessage="Administrator privileges are required to manage school results."
      >
        <div className="min-w-0 space-y-3.5 sm:space-y-6 lg:space-y-6">
          {toast ? (
            <ToastBanner
              variant={toast.variant}
              title={toast.title}
              message={toast.message}
              onDismiss={clearToast}
            />
          ) : null}

          <StatStrip
            items={[
              { label: 'Total Results', value: list.loading ? '—' : list.total, color: 'ink' },
              {
                label: 'Page Avg %',
                value: pageAvgPercentage === null ? '—' : formatPercentage(pageAvgPercentage),
                color: 'blue',
              },
              { label: 'Active Session', value: activeSessionName, color: 'green' },
            ]}
          />

          <Card className="min-w-0">
            <CardHeader className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:px-5 lg:py-4">
              <div className="min-w-0">
                <CardTitle>School Results</CardTitle>
                <CardDescription className="text-xs sm:text-sm">
                  Record and review external school exam marks alongside coaching performance.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={list.reload}
                  disabled={list.loading}
                >
                  Refresh
                </Button>
                <span className="hidden lg:inline-flex">
                  <Button type="button" size="sm" onClick={handleOpenCreate}>
                    Add School Result
                  </Button>
                </span>
              </div>
            </CardHeader>

            <ListControls
              filters={
                <>
                  <Select
                    value={sessionFilter}
                    onChange={(e) => setSessionFilter(e.target.value)}
                    className="h-9 w-full sm:w-44"
                    aria-label="Filter by academic session"
                  >
                    <option value="">All Sessions</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.isActive ? ' (Active)' : ''}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    className="h-9 w-full sm:w-44"
                    aria-label="Filter by class"
                  >
                    <option value="">All Classes</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {formatClassOption(c)}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={termFilter}
                    onChange={(e) => setTermFilter(e.target.value)}
                    className="h-9 w-full sm:w-40"
                    aria-label="Filter by term type"
                  >
                    <option value="">All Terms</option>
                    {SCHOOL_RESULT_TERM_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </>
              }
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search student, school, or exam…"
              activeFilterCount={activeFilterCount}
              onClearFilters={handleClearFilters}
              page={list.page}
              totalPages={list.totalPages}
              total={list.total}
              pageSize={list.pageSize}
              onPageChange={list.setPage}
              loading={list.loading}
              showPagination={false}
            />

            <CardContent className="p-0">
              <SchoolResultsView
                items={items}
                loading={list.loading}
                error={list.errorMsg}
                onRetry={list.reload}
                showStudentColumn
                rowActionLabel="View / Edit"
                onRowAction={(item) => setDetailItem(item)}
                emptyTitle="No school results found"
                emptyDescription={
                  activeFilterCount > 0
                    ? 'Try clearing your search or filters.'
                    : 'Click Add School Result to record a student’s external school examination marks.'
                }
              />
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

        {!anyDialogOpen ? (
          <button
            type="button"
            onClick={handleOpenCreate}
            aria-label="Add School Result"
            className="fixed bottom-24 right-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-fk-blue text-fk-surface shadow-lg shadow-fk-blue/40 transition-transform active:scale-95 lg:hidden"
          >
            <PlusIcon className="h-6 w-6" />
          </button>
        ) : null}

        {detailItem ? (
          <AdminSchoolResultDetailDialog
            key={detailItem.id}
            item={detailItem}
            onClose={() => setDetailItem(null)}
            onEdit={handleOpenEdit}
            onDeleted={handleDeleted}
          />
        ) : null}

        {formModal ? (
          <SchoolResultFormDialog
            key={formModal.key}
            mode={formModal.mode}
            initialItem={formModal.item}
            sessions={sessions}
            classes={classes}
            onClose={() => setFormModal(null)}
            onSaved={handleSaved}
            onDeleted={handleDeleted}
          />
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}
