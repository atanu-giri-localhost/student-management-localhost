'use client';

import { useId, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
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
 * Create or edit modal for class-level default monthly fee structures.
 * Monetary inputs are validated and converted to integer paise via `rupeesToPaise`.
 *
 * @param {{
 *   dialogState: {
 *     mode: 'create' | 'edit',
 *     structure?: {
 *       id: string,
 *       academicSessionId?: string,
 *       classId?: string,
 *       feeComponentId?: string,
 *       componentCode?: string,
 *       componentName?: string,
 *       defaultAmountPaise: number,
 *       effectiveFrom?: string,
 *     },
 *   },
 *   sessions: Array<{ id: string, name: string, isActive?: boolean }>,
 *   defaultSessionId?: string,
 *   classes: Array<{ id: string, name: string, section?: string | null }>,
 *   components: Array<{ id: string, code: string, name: string }>,
 *   onClose: () => void,
 *   onSaved?: () => void,
 * }} props
 */
export function FeeStructureDialog({
  dialogState,
  sessions = [],
  defaultSessionId = '',
  classes = [],
  components = [],
  onClose,
  onSaved,
}) {
  const isEdit = dialogState.mode === 'edit';
  const existing = dialogState.structure;

  const [academicSessionId, setAcademicSessionId] = useState(
    existing?.academicSessionId || defaultSessionId || ''
  );
  const [classId, setClassId] = useState(existing?.classId || '');
  const [feeComponentId, setFeeComponentId] = useState(existing?.feeComponentId || '');
  const [amountRupees, setAmountRupees] = useState(
    existing ? paiseToRupeesString(existing.defaultAmountPaise) : ''
  );
  const [effectiveFrom, setEffectiveFrom] = useState(existing?.effectiveFrom || todayIsoDate());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const sessionId = useId();
  const classFieldId = useId();
  const compId = useId();
  const amountId = useId();
  const effectiveId = useId();

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    let defaultAmountPaise;
    try {
      defaultAmountPaise = rupeesToPaise(amountRupees, { allowNegative: false, allowZero: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Enter a valid non-negative INR amount.');
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit) {
        if (!existing?.id) {
          setErrorMsg('Missing monthly class rate.');
          return;
        }
        await apiFetch(`/api/v1/finance/fee-structures/${existing.id}`, {
          method: 'PATCH',
          body: {
            defaultAmountPaise,
            ...(effectiveFrom ? { effectiveFrom } : {}),
          },
        });
      } else {
        if (!academicSessionId || !classId || !feeComponentId) {
          setErrorMsg('Session, class, and fee type are required.');
          return;
        }
        await apiFetch('/api/v1/finance/fee-structures', {
          method: 'POST',
          body: {
            academicSessionId,
            classId,
            feeComponentId,
            defaultAmountPaise,
            ...(effectiveFrom ? { effectiveFrom } : {}),
          },
        });
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to save monthly class rate.');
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
          ? `Edit Monthly Class Rate${existing?.componentCode ? ` (${formatEnumLabel(existing.componentCode)})` : ''}`
          : 'Add Monthly Class Rate'
      }
      titleClassName="text-base"
      description="Default monthly rate in INR (₹) for this class."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not save monthly class rate" message={errorMsg} /> : null}

        {!isEdit ? (
          <>
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-fk-ink">Class &amp; fee type</h3>
              <p className="text-xs text-fk-muted">
                Fields marked <span className="text-fk-danger">*</span> are required.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={sessionId} required>
                    Academic Session
                  </Label>
                  <Select
                    id={sessionId}
                    value={academicSessionId}
                    onChange={(e) => setAcademicSessionId(e.target.value)}
                    className={FINANCE_MODAL_INPUT_CLASS}
                    required
                  >
                    <option value="">Select session…</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.isActive ? ' (Active)' : ''}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={classFieldId} required>
                    Class
                  </Label>
                  <Select
                    id={classFieldId}
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    className={FINANCE_MODAL_INPUT_CLASS}
                    required
                  >
                    <option value="">Select class…</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.section ? ` - ${c.section}` : ''}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor={compId} required>
                    Fee Type
                  </Label>
                  <Select
                    id={compId}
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
          <h3 className="text-sm font-semibold text-fk-ink">Monthly rate &amp; schedule</h3>
          {isEdit ? (
            <p className="text-xs text-fk-muted">
              Fields marked <span className="text-fk-danger">*</span> are required.
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={amountId} required>
                Monthly Rate (INR ₹)
              </Label>
              <Input
                id={amountId}
                inputMode="decimal"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className={`${FINANCE_MODAL_INPUT_CLASS} tabular-nums`}
                required
                placeholder="1500.00"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={effectiveId}>Effective From</Label>
              <Input
                id={effectiveId}
                type="date"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className={FINANCE_MODAL_INPUT_CLASS}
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
