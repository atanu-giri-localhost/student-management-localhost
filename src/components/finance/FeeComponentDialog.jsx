'use client';

import { useId, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import {
  FEE_COMPONENT_CODES,
  FINANCE_MODAL_INPUT_CLASS,
  FORM_FOOTER,
  formatEnumLabel,
} from '@/components/finance/finance-helpers';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { apiFetch } from '@/lib/http/api-client';

/**
 * Create or edit modal for canonical fee components (`COACHING`, `MESS`, `OTHER`).
 *
 * @param {{
 *   dialogState: {
 *     mode: 'create' | 'edit',
 *     component?: { id: string, code: string, name?: string, description?: string | null },
 *   },
 *   onClose: () => void,
 *   onSaved?: () => void,
 * }} props
 */
export function FeeComponentDialog({ dialogState, onClose, onSaved }) {
  const isEdit = dialogState.mode === 'edit';
  const existing = dialogState.component;

  const [code, setCode] = useState(existing?.code || FEE_COMPONENT_CODES[0]);
  const [name, setName] = useState(existing?.name || '');
  const [description, setDescription] = useState(existing?.description || '');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const codeId = useId();
  const nameId = useId();
  const descId = useId();

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Fee type name is required.');
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit) {
        if (!existing?.id) {
          setErrorMsg('Missing fee type.');
          return;
        }
        await apiFetch(`/api/v1/finance/fee-components/${existing.id}`, {
          method: 'PATCH',
          body: {
            name: trimmedName,
            description: description.trim() || null,
          },
        });
      } else {
        await apiFetch('/api/v1/finance/fee-components', {
          method: 'POST',
          body: {
            code,
            name: trimmedName,
            description: description.trim() || null,
          },
        });
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to save fee type.');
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
          ? `Edit Fee Type${existing?.code ? ` (${formatEnumLabel(existing.code)})` : ''}`
          : 'Add Fee Type'
      }
      titleClassName="text-base"
      description="Set up the types of fees your institute charges."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not save fee type" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Fee type details</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {!isEdit ? (
              <div className="space-y-1.5">
                <Label htmlFor={codeId} required>
                  Code
                </Label>
                <Select
                  id={codeId}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className={FINANCE_MODAL_INPUT_CLASS}
                  required
                >
                  {FEE_COMPONENT_CODES.map((c) => (
                    <option key={c} value={c}>
                      {formatEnumLabel(c)}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            <div className={isEdit ? 'space-y-1.5 sm:col-span-2' : 'space-y-1.5'}>
              <Label htmlFor={nameId} required>
                Name
              </Label>
              <Input
                id={nameId}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={FINANCE_MODAL_INPUT_CLASS}
                required
                placeholder="e.g. Coaching Fee"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={descId}>Description (optional)</Label>
              <Input
                id={descId}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={FINANCE_MODAL_INPUT_CLASS}
                placeholder="Monthly tuition charge"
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
