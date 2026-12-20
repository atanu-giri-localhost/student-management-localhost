'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { StudentPicker } from '@/components/finance/StudentPicker';
import {
  FINANCE_MODAL_INPUT_CLASS,
  FORM_FOOTER,
  formatEnumLabel,
} from '@/components/finance/finance-helpers';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { paiseToRupeesString, rupeesToPaise } from '@/lib/money/format';

/**
 * Create or edit modal for per-enrollment student fee overrides.
 * Fetches student enrollments on student change and converts INR input to integer paise.
 *
 * @param {{
 *   dialogState: {
 *     mode: 'create' | 'edit',
 *     override?: {
 *       id: string,
 *       enrollmentId?: string,
 *       feeComponentId?: string,
 *       componentCode?: string,
 *       componentName?: string,
 *       customAmountPaise: number,
 *       reason?: string | null,
 *       effectiveFrom?: string,
 *     },
 *   },
 *   students: Array<{ id: string, fullName: string, admissionNumber: string }>,
 *   components: Array<{ id: string, code: string, name: string }>,
 *   sessionLabel: (id: string | null | undefined) => string,
 *   classLabel: (id: string | null | undefined) => string,
 *   onClose: () => void,
 *   onSaved?: () => void,
 * }} props
 */
export function StudentOverrideDialog({
  dialogState,
  students = [],
  components = [],
  sessionLabel,
  classLabel,
  onClose,
  onSaved,
}) {
  const isEdit = dialogState.mode === 'edit';
  const existing = dialogState.override;

  const [studentId, setStudentId] = useState('');
  const [enrollments, setEnrollments] = useState([]);
  const [loadingEnrollments, setLoadingEnrollments] = useState(false);
  const [enrollmentId, setEnrollmentId] = useState(existing?.enrollmentId || '');
  const [feeComponentId, setFeeComponentId] = useState(existing?.feeComponentId || '');
  const [amountRupees, setAmountRupees] = useState(
    existing ? paiseToRupeesString(existing.customAmountPaise) : ''
  );
  const [reason, setReason] = useState(existing?.reason || '');
  const [effectiveFrom, setEffectiveFrom] = useState(existing?.effectiveFrom || todayIsoDate());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const enrollmentReqRef = useRef(0);

  const studentFieldId = useId();
  const enrollmentFieldId = useId();
  const compFieldId = useId();
  const amountFieldId = useId();
  const effectiveFieldId = useId();
  const reasonFieldId = useId();

  const selectedStudentLabel = useMemo(() => {
    if (!studentId || students.length === 0) return '';
    const matched = students.find((st) => st.id === studentId);
    if (!matched) return '';
    return matched.admissionNumber
      ? `${matched.fullName} (${matched.admissionNumber})`
      : matched.fullName || '';
  }, [studentId, students]);

  async function handleStudentChange(nextStudentId) {
    const reqId = enrollmentReqRef.current + 1;
    enrollmentReqRef.current = reqId;
    setStudentId(nextStudentId);
    setEnrollmentId('');
    setEnrollments([]);
    if (!nextStudentId) {
      setLoadingEnrollments(false);
      return;
    }

    setLoadingEnrollments(true);
    try {
      const res = await apiFetch(
        `/api/v1/students/${encodeURIComponent(nextStudentId)}/enrollments?page=1&pageSize=25`
      );
      if (enrollmentReqRef.current !== reqId) return;
      const list = Array.isArray(res?.data) ? res.data : [];
      setEnrollments(list);
      const active = list.find((e) => e.enrollmentStatus === 'ACTIVE') || list[0];
      if (active) {
        setEnrollmentId(active.id);
      }
    } catch {
      if (enrollmentReqRef.current !== reqId) return;
      setEnrollments([]);
    } finally {
      if (enrollmentReqRef.current === reqId) {
        setLoadingEnrollments(false);
      }
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    let customAmountPaise;
    try {
      customAmountPaise = rupeesToPaise(amountRupees, { allowNegative: false, allowZero: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Enter a valid non-negative INR amount.');
      return;
    }

    if (!effectiveFrom) {
      setErrorMsg('Effective date is required.');
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit) {
        if (!existing?.id) {
          setErrorMsg('Missing custom student rate.');
          return;
        }
        await apiFetch(`/api/v1/finance/student-fee-assignments/${existing.id}`, {
          method: 'PATCH',
          body: {
            customAmountPaise,
            reason: reason.trim() || null,
            effectiveFrom,
          },
        });
      } else {
        if (!studentId || !enrollmentId || !feeComponentId || !effectiveFrom) {
          setErrorMsg('Student, enrollment, fee type, and effective date are required.');
          return;
        }
        await apiFetch('/api/v1/finance/student-fee-assignments', {
          method: 'POST',
          body: {
            enrollmentId,
            feeComponentId,
            customAmountPaise,
            reason: reason.trim() || null,
            effectiveFrom,
          },
        });
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to save custom student rate.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={
        isEdit
          ? `Edit Custom Student Rate${existing?.componentCode ? ` (${formatEnumLabel(existing.componentCode)})` : ''}`
          : 'Add Custom Student Rate'
      }
      titleClassName="text-base"
      description="Set a custom monthly rate for one student enrollment."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? (
          <ErrorBanner title="Could not save custom student rate" message={errorMsg} />
        ) : null}

        {!isEdit ? (
          <>
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-fk-ink">Student &amp; fee type</h3>
              <p className="text-xs text-fk-muted">
                Fields marked <span className="text-fk-danger">*</span> are required.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={studentFieldId} required>
                    Student
                  </Label>
                  <StudentPicker
                    id={studentFieldId}
                    value={studentId}
                    selectedLabel={selectedStudentLabel}
                    onChange={(nextId) => handleStudentChange(nextId)}
                    placeholder="Search student…"
                    aria-label="Select student for custom rate"
                    inputClassName={FINANCE_MODAL_INPUT_CLASS}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={enrollmentFieldId} required>
                    Enrollment
                  </Label>
                  <Select
                    id={enrollmentFieldId}
                    value={enrollmentId}
                    onChange={(e) => setEnrollmentId(e.target.value)}
                    className={FINANCE_MODAL_INPUT_CLASS}
                    disabled={loadingEnrollments}
                    required
                  >
                    <option value="">
                      {loadingEnrollments ? 'Loading enrollments…' : 'Select enrollment…'}
                    </option>
                    {enrollments.map((enr) => (
                      <option key={enr.id} value={enr.id}>
                        {sessionLabel(enr.academicSessionId)} · {classLabel(enr.classId)} (
                        {formatEnumLabel(enr.enrollmentStatus)})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor={compFieldId} required>
                    Fee Type
                  </Label>
                  <Select
                    id={compFieldId}
                    value={feeComponentId}
                    onChange={(e) => setFeeComponentId(e.target.value)}
                    className={FINANCE_MODAL_INPUT_CLASS}
                    required
                  >
                    <option value="">Select fee type…</option>
                    {components.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({formatEnumLabel(c.code)})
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
          <h3 className="text-sm font-semibold text-fk-ink">Custom rate &amp; schedule</h3>
          {isEdit ? (
            <p className="text-xs text-fk-muted">
              Fields marked <span className="text-fk-danger">*</span> are required.
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={amountFieldId} required>
                Custom Rate (INR ₹)
              </Label>
              <Input
                id={amountFieldId}
                inputMode="decimal"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className={`${FINANCE_MODAL_INPUT_CLASS} tabular-nums`}
                required
                placeholder="1000.00"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={effectiveFieldId} required>
                Effective From
              </Label>
              <Input
                id={effectiveFieldId}
                type="date"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className={FINANCE_MODAL_INPUT_CLASS}
                required
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={reasonFieldId}>Reason (optional)</Label>
              <Input
                id={reasonFieldId}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={FINANCE_MODAL_INPUT_CLASS}
                placeholder="Sibling concession / merit scholarship"
              />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
