'use client';

import { useMemo, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function resolveClassOptionLabel(option) {
  if (!option) return '—';
  if (option.label) return option.label;
  return `${option.name || option.id}${option.section ? ` - ${option.section}` : ''}`;
}

/**
 * Shared dialog for adding or editing an exam subject paper.
 * Accepts scoped `classOptions` (only `CLASS_TEACHER` classes for teachers; all classes for admins).
 * Automatically pins class selection when the parent examination is class-owned (`exam.classId !== null`).
 *
 * @param {{
 *   mode: 'create' | 'edit',
 *   item?: Record<string, any> | null,
 *   exam: { id: string, academicSessionId: string, classId?: string | null, startDate?: string | null },
 *   classOptions: Array<{ id: string, name?: string, section?: string | null, label?: string }>,
 *   subjects: Array<{ id: string, code?: string, name?: string }>,
 *   defaultClassId?: string,
 *   onClose: () => void,
 *   onSaved: () => void,
 * }} props
 */
export function ExamSubjectDialog({
  mode,
  item = null,
  exam,
  classOptions = [],
  subjects = [],
  defaultClassId = '',
  onClose,
  onSaved,
}) {
  const isEdit = mode === 'edit';
  const lockedClassId = exam?.classId || null;

  const availableClassOptions = useMemo(() => {
    if (!lockedClassId) return classOptions;
    const match = classOptions.find((c) => c.id === lockedClassId);
    return match ? [match] : [{ id: lockedClassId, label: lockedClassId }];
  }, [classOptions, lockedClassId]);

  const [classId, setClassId] = useState(() => {
    if (item?.classId) return item.classId;
    if (lockedClassId) return lockedClassId;
    if (defaultClassId && availableClassOptions.some((c) => c.id === defaultClassId)) {
      return defaultClassId;
    }
    return availableClassOptions[0]?.id || '';
  });
  const [subjectId, setSubjectId] = useState(item?.subjectId || '');
  const [examDate, setExamDate] = useState(item?.examDate || exam?.startDate || '');
  const [maxMarks, setMaxMarks] = useState(
    item?.maxMarks !== undefined ? String(item.maxMarks) : '100'
  );
  const [passingMarks, setPassingMarks] = useState(
    item?.passingMarks !== undefined ? String(item.passingMarks) : '35'
  );
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  const mappedSubjects = useApiList(
    !isEdit && exam?.academicSessionId && classId
      ? `/api/v1/classes/${classId}/subjects?academicSessionId=${exam.academicSessionId}`
      : null
  );
  const subjectOptions =
    mappedSubjects.data.length > 0
      ? mappedSubjects.data.map((m) => ({
          id: m.subjectId,
          label: `${m.subjectCode || ''} — ${m.subjectName || m.subjectId}`,
        }))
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
      titleClassName="text-base"
      description="Subject must be mapped to the class in Academics → Class Curriculum for this exam's session."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? (
          <ErrorBanner
            title={isEdit ? 'Could not update exam paper' : 'Could not add exam paper'}
            message={errorMsg}
          />
        ) : null}

        {!isEdit ? (
          <>
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-fk-ink">Class &amp; subject</h3>
              <p className="text-xs text-fk-muted">
                Fields marked <span className="text-fk-danger">*</span> are required.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="es-class" required>
                    Class
                  </Label>
                  <Select
                    id="es-class"
                    value={classId}
                    onChange={(e) => {
                      setClassId(e.target.value);
                      setSubjectId('');
                    }}
                    disabled={Boolean(lockedClassId)}
                    required
                  >
                    {availableClassOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {resolveClassOptionLabel(c)}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="es-subject" required>
                    Subject {mappedSubjects.data.length === 0 ? '(Map in Curriculum)' : ''}
                  </Label>
                  <Select
                    id="es-subject"
                    value={effectiveSubjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    required
                  >
                    {subjectOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            </section>

            <div className="border-t border-fk-border" />
          </>
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Paper schedule &amp; marks</h3>
          {isEdit ? (
            <p className="text-xs text-fk-muted">
              Fields marked <span className="text-fk-danger">*</span> are required.
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="es-date" required>
                Exam Date
              </Label>
              <Input
                id="es-date"
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="es-max" required>
                Max Marks
              </Label>
              <Input
                id="es-max"
                type="number"
                step="0.5"
                min="1"
                value={maxMarks}
                onChange={(e) => setMaxMarks(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="es-pass" required>
                Passing Marks
              </Label>
              <Input
                id="es-pass"
                type="number"
                step="0.5"
                min="0"
                value={passingMarks}
                onChange={(e) => setPassingMarks(e.target.value)}
                required
              />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={loading || (!isEdit && (!classId || !effectiveSubjectId))}
          >
            {loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Paper'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
