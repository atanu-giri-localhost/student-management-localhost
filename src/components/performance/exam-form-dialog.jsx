'use client';

import { useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useApiSubmit } from '@/lib/auth/use-api-submit';

export const EXAM_TYPES = ['UNIT_TEST', 'MONTHLY_TEST', 'HALF_YEARLY', 'FINAL'];

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function resolveClassOptionLabel(option) {
  if (!option) return '—';
  if (option.label) return option.label;
  return `${option.name || option.id}${option.section ? ` - ${option.section}` : ''}`;
}

/**
 * Shared dialog for creating or editing an examination header.
 * Supports session-wide exams (admins) and class-owned exams (`CLASS_TEACHER` or admins).
 * `classId` and `academicSessionId` are immutable after creation and omitted from PATCH payloads.
 *
 * @param {{
 *   mode: 'create' | 'edit',
 *   item?: Record<string, any> | null,
 *   sessions: Array<{ id: string, name: string, isActive?: boolean }>,
 *   defaultSessionId?: string,
 *   classOptions?: Array<{ id: string, name?: string, section?: string | null, label?: string }> | null,
 *   requireClass?: boolean,
 *   lockSession?: boolean,
 *   onClose: () => void,
 *   onSaved: (saved: Record<string, any> | undefined) => void,
 * }} props
 */
export function ExamFormDialog({
  mode,
  item = null,
  sessions = [],
  defaultSessionId = '',
  classOptions = null,
  requireClass = false,
  lockSession = false,
  onClose,
  onSaved,
}) {
  const isEdit = mode === 'edit';
  const normalizedClasses = Array.isArray(classOptions) ? classOptions : null;
  const showClassSelector = !isEdit && (normalizedClasses !== null || requireClass);

  const [academicSessionId, setAcademicSessionId] = useState(
    item?.academicSessionId || defaultSessionId || sessions[0]?.id || ''
  );
  const [classId, setClassId] = useState(() => {
    if (item?.classId) return item.classId;
    if (requireClass) return normalizedClasses?.[0]?.id || '';
    return '';
  });
  const [name, setName] = useState(item?.name || '');
  const [examType, setExamType] = useState(item?.examType || 'UNIT_TEST');
  const [startDate, setStartDate] = useState(item?.startDate || '');
  const [endDate, setEndDate] = useState(item?.endDate || '');
  const [isPublished, setIsPublished] = useState(Boolean(item?.isPublished));
  const [validationError, setValidationError] = useState('');
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  const editScopeLabel = (() => {
    if (!isEdit) return '';
    if (!item?.classId) return 'All Classes (Session-wide)';
    const matched = normalizedClasses?.find((c) => c.id === item.classId);
    return matched ? resolveClassOptionLabel(matched) : item.classId;
  })();

  async function handleSubmit(event) {
    event.preventDefault();
    setValidationError('');

    if (!isEdit && requireClass && !classId) {
      setValidationError('Select an assigned class for this examination.');
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      setValidationError('End date must be on or after start date.');
      return;
    }

    try {
      const payload = isEdit
        ? { name: name.trim(), examType, startDate, endDate, isPublished }
        : {
            academicSessionId,
            ...(showClassSelector ? { classId: classId || null } : {}),
            name: name.trim(),
            examType,
            startDate,
            endDate,
            isPublished,
          };
      const url = isEdit ? `/api/v1/examinations/${item.id}` : '/api/v1/examinations';
      const res = await submit(url, payload);
      onSaved(res?.data);
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  const displayError = validationError || errorMsg;

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Edit Examination' : 'Create Examination'}
      titleClassName="text-base"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {displayError ? (
          <ErrorBanner
            title={isEdit ? 'Could not update examination' : 'Could not create examination'}
            message={displayError}
          />
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Examination details</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {!isEdit ? (
              <div className={showClassSelector ? 'space-y-1.5' : 'space-y-1.5 sm:col-span-2'}>
                <Label htmlFor="ex-session" required>
                  Academic Session
                </Label>
                <Select
                  id="ex-session"
                  value={academicSessionId}
                  onChange={(e) => setAcademicSessionId(e.target.value)}
                  disabled={lockSession && Boolean(academicSessionId)}
                  required
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.isActive ? ' (Active)' : ''}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}

            {showClassSelector ? (
              <div className="space-y-1.5">
                <Label htmlFor="ex-class" required={requireClass}>
                  Class Scope
                </Label>
                <Select
                  id="ex-class"
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  required={requireClass}
                >
                  {!requireClass ? (
                    <option value="">All Classes (Session-wide)</option>
                  ) : null}
                  {requireClass && (!normalizedClasses || normalizedClasses.length === 0) ? (
                    <option value="">No assigned classes</option>
                  ) : null}
                  {(normalizedClasses || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {resolveClassOptionLabel(c)}
                    </option>
                  ))}
                </Select>
                <p className="text-[11px] text-fk-muted">
                  Class scope cannot be changed after creation.
                </p>
              </div>
            ) : null}

            {isEdit ? (
              <div className="rounded-lg border border-fk-border bg-fk-canvas/70 px-3 py-2 text-xs text-fk-muted sm:col-span-2">
                <span className="font-medium text-fk-ink">Scope (locked):</span> {editScopeLabel}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="ex-name" required>
                Examination Name
              </Label>
              <Input
                id="ex-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Mid-Term Examination"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ex-type" required>
                Exam Type
              </Label>
              <Select
                id="ex-type"
                value={examType}
                onChange={(e) => setExamType(e.target.value)}
                required
              >
                {EXAM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Schedule &amp; publication</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ex-start" required>
                Start Date
              </Label>
              <Input
                id="ex-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ex-end" required>
                End Date
              </Label>
              <Input
                id="ex-end"
                type="date"
                min={startDate || undefined}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
              />
            </div>
          </div>
          <label className="flex items-center gap-2 pt-1 text-sm font-medium text-fk-ink">
            <input
              type="checkbox"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
              className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
            />
            Publish results to Student &amp; Parent portals
          </label>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={loading || (!isEdit && (!academicSessionId || (requireClass && !classId)))}
          >
            {loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Examination'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
