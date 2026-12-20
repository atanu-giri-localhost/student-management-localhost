'use client';

import { useEffect, useMemo, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { StudentPicker } from '@/components/finance/StudentPicker';
import { FORM_FOOTER, formatEnumLabel } from '@/components/finance/finance-helpers';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR, paiseToRupeesString, rupeesToPaise } from '@/lib/money/format';

export const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER'];

function buildInitialAllocations(initialInvoiceId, outstandingPaise) {
  if (initialInvoiceId && typeof outstandingPaise === 'number' && outstandingPaise > 0) {
    return { [initialInvoiceId]: paiseToRupeesString(outstandingPaise) };
  }
  return {};
}

function PaymentModalForm({
  onClose,
  onSubmit,
  onSuccess,
  onReceiptIssued,
  initialStudentId,
  studentName,
  students,
  providedInvoices,
  initialInvoiceId,
  outstandingPaise,
  externalSubmitting,
}) {
  const [selectedStudentId, setSelectedStudentId] = useState(initialStudentId || '');
  const [amount, setAmount] = useState(
    typeof outstandingPaise === 'number' && outstandingPaise > 0
      ? paiseToRupeesString(outstandingPaise)
      : ''
  );
  const [method, setMethod] = useState('CASH');
  const [reference, setReference] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => todayIsoDate());
  const [notes, setNotes] = useState('');
  const [issueReceipt, setIssueReceipt] = useState(true);
  const [allocationInputs, setAllocationInputs] = useState(() =>
    buildInitialAllocations(initialInvoiceId, outstandingPaise)
  );
  const [fetchedInvoices, setFetchedInvoices] = useState([]);
  const [loadingInvoices, setLoadingInvoices] = useState(
    () => Boolean(initialStudentId) && !Array.isArray(providedInvoices)
  );
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (Array.isArray(providedInvoices) || !selectedStudentId) {
      return undefined;
    }
    let cancelled = false;
    apiFetch(`/api/v1/finance/invoices?studentId=${encodeURIComponent(selectedStudentId)}&page=1&pageSize=50`)
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        setFetchedInvoices(rows.filter((inv) => inv.status !== 'PAID'));
      })
      .catch(() => {
        if (!cancelled) setFetchedInvoices([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingInvoices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [providedInvoices, selectedStudentId]);

  const openInvoices = useMemo(() => {
    const source = Array.isArray(providedInvoices) ? providedInvoices : fetchedInvoices;
    return source.filter((inv) => (!selectedStudentId || inv.studentId === selectedStudentId) && inv.status !== 'PAID');
  }, [providedInvoices, fetchedInvoices, selectedStudentId]);

  function handleStudentChange(nextStudentId) {
    setSelectedStudentId(nextStudentId);
    setAllocationInputs({});
    setFetchedInvoices([]);
    setLoadingInvoices(Boolean(nextStudentId) && !Array.isArray(providedInvoices));
    setError('');
  }

  function handleAmountChange(nextAmount) {
    setAmount(nextAmount);
    if (initialInvoiceId && Object.keys(allocationInputs).length <= 1) {
      setAllocationInputs(nextAmount.trim() ? { [initialInvoiceId]: nextAmount.trim() } : {});
    }
  }

  function handleAllocationChange(invoiceId, val) {
    setAllocationInputs((prev) => {
      const next = { ...prev };
      if (val === '') {
        delete next[invoiceId];
      } else {
        next[invoiceId] = val;
      }
      return next;
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (!selectedStudentId) {
      setError('Please select a student.');
      return;
    }

    let amountPaidPaise;
    try {
      amountPaidPaise = rupeesToPaise(amount, { allowNegative: false, allowZero: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enter a valid INR amount greater than zero.');
      return;
    }

    const trimmedRef = reference.trim();
    if ((method === 'UPI' || method === 'BANK_TRANSFER') && !trimmedRef) {
      setError('Transaction reference is required for UPI and Bank Transfer payments.');
      return;
    }

    if (!paymentDate) {
      setError('Payment date is required.');
      return;
    }

    const allocations = [];
    let totalAllocatedPaise = 0;

    for (const [invoiceId, rawVal] of Object.entries(allocationInputs)) {
      const text = String(rawVal ?? '').trim();
      if (!text) continue;
      let allocPaise;
      try {
        allocPaise = rupeesToPaise(text, { allowNegative: false, allowZero: false });
      } catch (err) {
        setError(`Invalid allocation amount: ${err instanceof Error ? err.message : 'Enter up to 2 decimal places.'}`);
        return;
      }
      const matchedInv = openInvoices.find((inv) => inv.id === invoiceId);
      const maxAllowed =
        typeof matchedInv?.outstandingPaise === 'number'
          ? matchedInv.outstandingPaise
          : invoiceId === initialInvoiceId && typeof outstandingPaise === 'number'
            ? outstandingPaise
            : null;
      if (maxAllowed !== null && allocPaise > maxAllowed) {
        setError(
          `Allocation for ${matchedInv?.invoiceNumber || 'selected invoice'} exceeds outstanding balance (${formatINR(maxAllowed)}).`
        );
        return;
      }
      totalAllocatedPaise += allocPaise;
      allocations.push({ invoiceId, allocatedAmountPaise: allocPaise });
    }

    if (totalAllocatedPaise > amountPaidPaise) {
      setError(
        `Total allocated (${formatINR(totalAllocatedPaise)}) cannot exceed payment amount (${formatINR(amountPaidPaise)}).`
      );
      return;
    }

    const payload = {
      studentId: selectedStudentId,
      amountPaidPaise,
      paymentMethod: method,
      transactionReference: trimmedRef || null,
      paymentDate,
      notes: notes.trim() || null,
      issueReceipt: Boolean(issueReceipt),
      idempotencyKey,
      ...(allocations.length > 0 ? { allocations } : {}),
    };

    setSubmitting(true);
    try {
      let result;
      if (typeof onSubmit === 'function') {
        result = await onSubmit(payload);
      } else {
        const res = await apiFetch('/api/v1/finance/payments', {
          method: 'POST',
          body: payload,
        });
        result = res?.data ?? res;
      }

      setAmount('');
      setMethod('CASH');
      setReference('');
      setNotes('');
      setAllocationInputs({});
      setIdempotencyKey(crypto.randomUUID());

      onSuccess?.(result);
      if (payload.issueReceipt && result?.payment?.receipt) {
        onReceiptIssued?.(result.payment.receipt, result.payment);
      }
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Unable to record payment.');
    } finally {
      setSubmitting(false);
    }
  }

  const isBusy = submitting || externalSubmitting;
  const requiresReference = method === 'UPI' || method === 'BANK_TRANSFER';

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error ? <ErrorBanner title="Payment failed" message={error} /> : null}

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-fk-ink">Payment details</h3>
        <p className="text-xs text-fk-muted">
          Fields marked <span className="text-fk-danger">*</span> are required.
        </p>

        {typeof outstandingPaise === 'number' ? (
          <div className="flex items-center justify-between rounded-lg border border-fk-border bg-fk-canvas px-3 py-2 text-sm">
            <span className="text-fk-muted">
              {studentName ? `${studentName} · Outstanding` : 'Invoice Outstanding'}
            </span>
            <span className="font-semibold text-fk-ink tabular-nums">{formatINR(outstandingPaise)}</span>
          </div>
        ) : null}

        {!initialStudentId ? (
          <div className="space-y-1.5">
            <Label htmlFor="pay-student" required>Student</Label>
            <StudentPicker
              id="pay-student"
              value={selectedStudentId}
              selectedLabel={
                selectedStudentId && students.length > 0
                  ? (() => {
                      const matched = students.find((st) => st.id === selectedStudentId);
                      if (!matched) return '';
                      return matched.admissionNumber
                        ? `${matched.fullName} (${matched.admissionNumber})`
                        : matched.fullName || '';
                    })()
                  : ''
              }
              onChange={(nextId) => handleStudentChange(nextId)}
              placeholder="Search student…"
              aria-label="Select student for payment"
              inputClassName="h-10 sm:h-9"
              required
            />
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pay-amount" required>Amount (INR ₹)</Label>
            <Input
              id="pay-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => handleAmountChange(e.target.value)}
              required
              placeholder="0.00"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pay-method" required>Payment Method</Label>
            <Select
              id="pay-method"
              value={method}
              onChange={(e) => {
                setMethod(e.target.value);
                setError('');
              }}
              required
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>{formatEnumLabel(m)}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pay-date" required>Payment Date</Label>
            <Input
              id="pay-date"
              type="date"
              value={paymentDate}
              onChange={(e) => {
                setPaymentDate(e.target.value);
              }}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pay-ref" required={requiresReference}>
              {requiresReference ? 'UPI / Bank Reference' : 'Reference (optional)'}
            </Label>
            <Input
              id="pay-ref"
              value={reference}
              onChange={(e) => {
                setReference(e.target.value);
              }}
              required={requiresReference}
              maxLength={150}
              placeholder={method === 'UPI' ? 'UPI transaction / UTR ID' : method === 'BANK_TRANSFER' ? 'NEFT / IMPS / UTR reference' : 'Optional receipt note'}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="pay-notes">Notes (optional)</Label>
            <Input
              id="pay-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={500}
              placeholder="Counter note or installment details"
            />
          </div>
        </div>
      </section>

      {selectedStudentId ? (
        <>
          <div className="border-t border-fk-border" />

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-fk-ink">Invoice allocations (optional)</h3>
              {loadingInvoices ? <span className="text-xs text-fk-muted">Loading invoices…</span> : null}
            </div>
            <div className="space-y-2 rounded-lg border border-fk-border p-3">
              {openInvoices.length === 0 ? (
                <p className="text-xs text-fk-muted">
                  {initialInvoiceId
                    ? 'Allocation will apply to the selected invoice.'
                    : 'No unpaid or partially paid invoices found. Payment will be recorded as unallocated.'}
                </p>
              ) : (
                <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                  {openInvoices.map((inv) => {
                    const invOutstanding =
                      typeof inv.outstandingPaise === 'number'
                        ? inv.outstandingPaise
                        : inv.totalAmountPaise;
                    return (
                      <div key={inv.id} className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="truncate font-mono font-medium text-fk-ink">
                            {inv.invoiceNumber}
                          </p>
                          <p className="text-fk-muted tabular-nums">
                            {inv.billingMonth}/{inv.billingYear} · Due {formatINR(invOutstanding)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleAllocationChange(inv.id, paiseToRupeesString(invOutstanding))}
                          >
                            Full
                          </Button>
                          <Input
                            aria-label={`Allocate amount for ${inv.invoiceNumber}`}
                            inputMode="decimal"
                            value={allocationInputs[inv.id] ?? ''}
                            onChange={(e) => handleAllocationChange(inv.id, e.target.value)}
                            placeholder="0.00"
                            className="h-8 w-24 text-right text-xs tabular-nums"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </>
      ) : null}

      <div className="border-t border-fk-border" />

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-fk-ink">Receipt</h3>
        <label className="flex items-center gap-2 text-sm text-fk-ink">
          <input
            type="checkbox"
            checked={issueReceipt}
            onChange={(e) => setIssueReceipt(e.target.checked)}
            className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
          />
          Issue printable receipt immediately
        </label>
      </section>

      <div className={FORM_FOOTER}>
        <Button type="button" variant="outline" onClick={onClose} disabled={isBusy}>Cancel</Button>
        <Button type="submit" disabled={isBusy}>{isBusy ? 'Recording…' : 'Record Payment'}</Button>
      </div>
    </form>
  );
}

/**
 * Payment capture modal backed by `POST /api/v1/finance/payments`.
 * Uses exact decimal-string INR-to-paise conversion (`rupeesToPaise`) and enforces
 * transaction references for UPI and Bank Transfer methods.
 */
export function PaymentModal({
  open,
  onClose,
  onSubmit,
  onSuccess,
  onReceiptIssued,
  studentId = '',
  studentName = '',
  students = [],
  invoices = null,
  initialInvoiceId = '',
  outstandingPaise,
  submitting = false,
}) {
  const formKey = `${open ? 'open' : 'closed'}-${studentId}-${initialInvoiceId}`;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Record Payment"
      titleClassName="text-base"
      description={studentName ? `Payment for ${studentName}` : 'Capture a fee payment in INR (converted to exact paise).'}
      className="max-w-xl"
    >
      {open ? (
        <PaymentModalForm
          key={formKey}
          onClose={onClose}
          onSubmit={onSubmit}
          onSuccess={onSuccess}
          onReceiptIssued={onReceiptIssued}
          initialStudentId={studentId}
          studentName={studentName}
          students={students}
          providedInvoices={invoices}
          initialInvoiceId={initialInvoiceId}
          outstandingPaise={outstandingPaise}
          externalSubmitting={submitting}
        />
      ) : null}
    </Dialog>
  );
}
