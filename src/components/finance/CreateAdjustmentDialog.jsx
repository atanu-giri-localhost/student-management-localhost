'use client';

import { useEffect, useMemo, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { StudentPicker } from '@/components/finance/StudentPicker';
import {
  ADJUSTMENT_TYPE_LABELS,
  ADJUSTMENT_TYPES,
  FINANCE_MODAL_INPUT_CLASS,
  FORM_FOOTER,
  TEXTAREA_CLASSES,
  formatBillingPeriod,
  formatFinanceLabel,
} from '@/components/finance/finance-helpers';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR, rupeesToPaise } from '@/lib/money/format';

/**
 * Dialog for adding a waiver, discount, late fine, or correction to a monthly bill.
 * Waivers and discounts apply as negative credits; late fines require positive amounts;
 * corrections accept non-zero positive or negative amounts.
 *
 * @param {{
 *   initialContext?: { studentId?: string, studentName?: string, invoiceId?: string, enrollmentId?: string } | null,
 *   students?: Array<{ id: string, fullName: string, admissionNumber?: string | null }>,
 *   components?: Array<{ id: string, name: string }>,
 *   onClose: () => void,
 *   onCreated?: () => void,
 * }} props
 */
export function CreateAdjustmentDialog({
  initialContext,
  students = [],
  components = [],
  onClose,
  onCreated,
}) {
  const [studentId, setStudentId] = useState(initialContext?.studentId || '');
  const [invoices, setInvoices] = useState([]);
  const [invoiceId, setInvoiceId] = useState(initialContext?.invoiceId || '');
  const [enrollmentId, setEnrollmentId] = useState(initialContext?.enrollmentId || '');
  const [feeComponentId, setFeeComponentId] = useState('');
  const [adjustmentType, setAdjustmentType] = useState('WAIVER');
  const [amountRupees, setAmountRupees] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const isStudentLocked = Boolean(initialContext?.studentId);
  const selectedStudentLabel = useMemo(() => {
    if (!studentId) return '';
    if (studentId === initialContext?.studentId && initialContext?.studentName) {
      return initialContext.studentName;
    }
    const matched = students.find((st) => st.id === studentId);
    if (!matched) return '';
    return matched.admissionNumber
      ? `${matched.fullName} (${matched.admissionNumber})`
      : matched.fullName || '';
  }, [studentId, initialContext?.studentId, initialContext?.studentName, students]);

  useEffect(() => {
    if (!initialContext?.studentId) return undefined;
    let cancelled = false;
    apiFetch(
      `/api/v1/finance/invoices?studentId=${encodeURIComponent(initialContext.studentId)}&page=1&pageSize=50`
    )
      .then((res) => {
        if (!cancelled) setInvoices(Array.isArray(res?.data) ? res.data : []);
      })
      .catch(() => {
        if (!cancelled) setInvoices([]);
      });
    return () => {
      cancelled = true;
    };
  }, [initialContext?.studentId]);

  async function handleStudentChange(nextStudentId) {
    setStudentId(nextStudentId);
    setInvoiceId('');
    setEnrollmentId('');
    setInvoices([]);
    if (!nextStudentId) return;
    try {
      const res = await apiFetch(
        `/api/v1/finance/invoices?studentId=${encodeURIComponent(nextStudentId)}&page=1&pageSize=50`
      );
      const list = Array.isArray(res?.data) ? res.data : [];
      setInvoices(list);
      if (list[0]) {
        setInvoiceId(list[0].id);
        setEnrollmentId(list[0].enrollmentId);
      }
    } catch {
      setInvoices([]);
    }
  }

  function handleInvoiceChange(nextInvId) {
    setInvoiceId(nextInvId);
    const inv = invoices.find((x) => x.id === nextInvId);
    setEnrollmentId(inv?.enrollmentId || '');
  }

  function computeSignedPaise() {
    if (!amountRupees.trim()) return null;
    try {
      const raw = rupeesToPaise(amountRupees, { allowNegative: true, allowZero: false });
      if (adjustmentType === 'WAIVER' || adjustmentType === 'DISCOUNT') {
        return -Math.abs(raw);
      }
      if (adjustmentType === 'LATE_FINE') {
        return Math.abs(raw);
      }
      return raw;
    } catch {
      return null;
    }
  }

  const previewPaise = computeSignedPaise();

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    if (!studentId || !invoiceId || !enrollmentId) {
      setErrorMsg('Select a student and target bill.');
      return;
    }

    let rawPaise;
    try {
      rawPaise = rupeesToPaise(amountRupees, { allowNegative: true, allowZero: false });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Enter a valid non-zero INR amount.');
      return;
    }

    let amountPaise = rawPaise;
    if (adjustmentType === 'WAIVER' || adjustmentType === 'DISCOUNT') {
      amountPaise = -Math.abs(rawPaise);
    } else if (adjustmentType === 'LATE_FINE') {
      if (rawPaise < 0) {
        setErrorMsg('Late fine must be a positive amount.');
        return;
      }
      amountPaise = rawPaise;
    }

    if (!reason.trim()) {
      setErrorMsg('Reason is required.');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/v1/finance/adjustments', {
        method: 'POST',
        body: {
          studentId,
          enrollmentId,
          invoiceId,
          feeComponentId: feeComponentId || null,
          adjustmentType,
          amountPaise,
          reason: reason.trim(),
          idempotencyKey: crypto.randomUUID(),
        },
      });
      onCreated?.();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to post adjustment.');
    } finally {
      setSubmitting(false);
    }
  }

  const previewColorClass =
    previewPaise < 0 ? 'text-fk-green' : previewPaise > 0 ? 'text-fk-danger' : 'text-fk-ink';

  return (
    <Dialog
      open
      onClose={() => {
        if (!submitting) onClose();
      }}
      title="Add Discount or Fine"
      titleClassName="text-base"
      description="Waivers and discounts reduce the bill. Late fines add to it. Corrections can reduce or add to the bill."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not save discount or fine" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Student &amp; bill</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="adj-student" required>
                Student
              </Label>
              <StudentPicker
                id="adj-student"
                value={studentId}
                selectedLabel={selectedStudentLabel}
                onChange={(nextId) => handleStudentChange(nextId)}
                disabled={isStudentLocked}
                placeholder={isStudentLocked ? 'Selected student' : 'Search student…'}
                aria-label="Select student for adjustment"
                inputClassName={FINANCE_MODAL_INPUT_CLASS}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adj-invoice" required>
                Target Bill
              </Label>
              <Select
                id="adj-invoice"
                value={invoiceId}
                onChange={(e) => handleInvoiceChange(e.target.value)}
                disabled={Boolean(initialContext?.invoiceId)}
                className={FINANCE_MODAL_INPUT_CLASS}
                required
              >
                <option value="">Select bill…</option>
                {invoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} ({formatBillingPeriod(inv.billingYear, inv.billingMonth)})
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Discount or fine details</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="adj-type" required>
                Type
              </Label>
              <Select
                id="adj-type"
                value={adjustmentType}
                onChange={(e) => setAdjustmentType(e.target.value)}
                className={FINANCE_MODAL_INPUT_CLASS}
                required
              >
                {ADJUSTMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {formatFinanceLabel(t, ADJUSTMENT_TYPE_LABELS)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adj-comp">Fee Type (optional)</Label>
              <Select
                id="adj-comp"
                value={feeComponentId}
                onChange={(e) => setFeeComponentId(e.target.value)}
                className={FINANCE_MODAL_INPUT_CLASS}
              >
                <option value="">Entire bill</option>
                {components.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="adj-amt" required>
                {adjustmentType === 'WAIVER' || adjustmentType === 'DISCOUNT'
                  ? 'Amount to Reduce Bill (INR ₹)'
                  : adjustmentType === 'LATE_FINE'
                    ? 'Late Fine Amount (INR ₹)'
                    : 'Correction Amount (INR ₹, use - to reduce or + to add)'}
              </Label>
              <Input
                id="adj-amt"
                inputMode="decimal"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className={FINANCE_MODAL_INPUT_CLASS}
                required
                placeholder={adjustmentType === 'CORRECTION' ? '-250.00 or 250.00' : '500.00'}
              />
              {previewPaise !== null ? (
                <p className="text-xs text-fk-muted tabular-nums">
                  {previewPaise < 0 ? (
                    <>
                      Reduces bill by{' '}
                      <span className={`font-semibold ${previewColorClass}`}>
                        {formatINR(Math.abs(previewPaise))}
                      </span>
                    </>
                  ) : (
                    <>
                      Adds{' '}
                      <span className={`font-semibold ${previewColorClass}`}>
                        {formatINR(Math.abs(previewPaise))}
                      </span>{' '}
                      to bill
                    </>
                  )}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="adj-reason" required>
                Reason
              </Label>
              <textarea
                id="adj-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                required
                placeholder="Why is this discount or fine being added?"
                className={TEXTAREA_CLASSES}
              />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Saving…' : 'Save Discount / Fine'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
