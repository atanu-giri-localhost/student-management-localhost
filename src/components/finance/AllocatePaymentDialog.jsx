'use client';

import { useEffect, useMemo, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import {
  FINANCE_MODAL_INPUT_CLASS,
  FORM_FOOTER,
  formatBillingPeriod,
  formatEnumLabel,
  lookupInvoiceNumber,
  lookupStudentLabel,
} from '@/components/finance/finance-helpers';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR, paiseToRupeesString, rupeesToPaise } from '@/lib/money/format';

function getInvoiceOutstandingPaise(inv) {
  if (!inv) return 0;
  return typeof inv.outstandingPaise === 'number' ? inv.outstandingPaise : inv.totalAmountPaise || 0;
}

/**
 * Dialog for allocating an unallocated posted payment balance to an open invoice.
 * Preserves server ceiling rules (`allocatedAmountPaise <= outstandingPaise` and `<= amountPaidPaise`).
 *
 * @param {{
 *   payment: {
 *     id: string,
 *     studentId: string,
 *     amountPaidPaise: number,
 *     paymentMethod?: string,
 *   },
 *   studentMap?: Map<string, { fullName?: string, admissionNumber?: string }> | Record<string, { fullName?: string, admissionNumber?: string }>,
 *   invoiceMap?: Map<string, { invoiceNumber?: string }> | Record<string, { invoiceNumber?: string }>,
 *   onClose: () => void,
 *   onAllocated?: () => void,
 * }} props
 */
export function AllocatePaymentDialog({
  payment,
  studentMap,
  invoiceMap,
  onClose,
  onAllocated,
}) {
  const [loading, setLoading] = useState(true);
  const [paymentDetail, setPaymentDetail] = useState(null);
  const [openInvoices, setOpenInvoices] = useState([]);
  const [invoiceId, setInvoiceId] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!payment?.id || !payment?.studentId) return undefined;
    let cancelled = false;
    Promise.all([
      apiFetch(`/api/v1/finance/payments/${payment.id}`),
      apiFetch(
        `/api/v1/finance/invoices?studentId=${encodeURIComponent(payment.studentId)}&page=1&pageSize=50`
      ),
    ])
      .then(([payRes, invRes]) => {
        if (cancelled) return;
        const det = payRes?.data ?? null;
        setPaymentDetail(det);
        const alreadyAllocatedIds = new Set((det?.allocations || []).map((a) => a.invoiceId));
        const rows = (Array.isArray(invRes?.data) ? invRes.data : []).filter(
          (inv) => inv.status !== 'PAID' && !alreadyAllocatedIds.has(inv.id)
        );
        setOpenInvoices(rows);
        if (rows[0] && det?.unallocatedPaise > 0) {
          setInvoiceId(rows[0].id);
          const invOut = getInvoiceOutstandingPaise(rows[0]);
          const maxCeiling = Math.min(det.unallocatedPaise, invOut, payment.amountPaidPaise);
          setAmountRupees(paiseToRupeesString(Math.max(0, maxCeiling)));
        }
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err?.message || 'Unable to load advance payment details.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [payment?.id, payment?.studentId, payment?.amountPaidPaise]);

  const selectedInvoice = useMemo(
    () => openInvoices.find((inv) => inv.id === invoiceId) || null,
    [openInvoices, invoiceId]
  );

  const selectedInvoiceOutstandingPaise = selectedInvoice
    ? getInvoiceOutstandingPaise(selectedInvoice)
    : 0;

  const remainingUnallocatedPaise = Math.min(
    paymentDetail?.unallocatedPaise ?? 0,
    payment?.amountPaidPaise ?? 0
  );

  const maxAllocatablePaise = selectedInvoice
    ? Math.max(0, Math.min(remainingUnallocatedPaise, selectedInvoiceOutstandingPaise))
    : Math.max(0, remainingUnallocatedPaise);

  if (!payment) return null;

  const studentDisplay = lookupStudentLabel(studentMap, payment.studentId);
  const methodDisplay = payment.paymentMethod ? formatEnumLabel(payment.paymentMethod) : '';
  const descriptionParts = [`Payment of ${formatINR(payment.amountPaidPaise)}`];
  if (methodDisplay && methodDisplay !== '—') {
    descriptionParts.push(`via ${methodDisplay}`);
  }
  if (studentDisplay !== '—') {
    descriptionParts.push(`for ${studentDisplay}`);
  }

  function handleInvoiceChange(nextId) {
    setInvoiceId(nextId);
    setErrorMsg('');
    const inv = openInvoices.find((item) => item.id === nextId);
    if (inv && paymentDetail?.unallocatedPaise > 0) {
      const invOut = getInvoiceOutstandingPaise(inv);
      const nextCeiling = Math.min(
        paymentDetail.unallocatedPaise,
        invOut,
        payment.amountPaidPaise
      );
      setAmountRupees(paiseToRupeesString(Math.max(0, nextCeiling)));
    } else {
      setAmountRupees('');
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');
    if (!invoiceId) {
      setErrorMsg('Select a bill.');
      return;
    }
    let paise;
    try {
      paise = rupeesToPaise(amountRupees, { allowNegative: false, allowZero: false });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Enter a valid positive INR amount.');
      return;
    }
    if (paise > payment.amountPaidPaise) {
      setErrorMsg(
        `Amount to apply cannot exceed payment total (${formatINR(payment.amountPaidPaise)}).`
      );
      return;
    }
    if (paymentDetail && paise > paymentDetail.unallocatedPaise) {
      setErrorMsg(
        `Amount to apply cannot exceed remaining advance balance (${formatINR(paymentDetail.unallocatedPaise)}).`
      );
      return;
    }
    if (selectedInvoice && paise > selectedInvoiceOutstandingPaise) {
      setErrorMsg(
        `Amount to apply cannot exceed bill balance (${formatINR(selectedInvoiceOutstandingPaise)}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/v1/finance/allocations', {
        method: 'POST',
        body: {
          paymentId: payment.id,
          invoiceId,
          allocatedAmountPaise: paise,
        },
      });
      onAllocated?.();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to apply advance to bill.');
    } finally {
      setSubmitting(false);
    }
  }

  const handleClose = () => {
    if (!submitting) onClose();
  };

  return (
    <Dialog
      open
      onClose={handleClose}
      title="Apply Advance to Bill"
      titleClassName="text-base"
      description={`${descriptionParts.join(' ')}.`}
    >
      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {errorMsg ? <ErrorBanner title="Could not apply advance" message={errorMsg} /> : null}

          {!paymentDetail ? (
            <div className={FORM_FOOTER}>
              <Button type="button" variant="outline" onClick={handleClose}>
                Close
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-lg border border-fk-border bg-fk-canvas px-3 py-2 text-sm">
                <span className="text-fk-muted">Remaining Advance</span>
                <span className="font-semibold text-fk-ink tabular-nums">
                  {formatINR(paymentDetail.unallocatedPaise ?? 0)}
                </span>
              </div>

              {paymentDetail.unallocatedPaise <= 0 ? (
                <>
                  <p className="text-sm text-fk-muted">
                    This payment has already been fully applied to bills.
                  </p>
                  <div className={FORM_FOOTER}>
                    <Button type="button" variant="outline" onClick={handleClose}>
                      Close
                    </Button>
                  </div>
                </>
              ) : openInvoices.length === 0 ? (
                <>
                  <p className="text-sm text-fk-muted">
                    No open bills found for this student.
                  </p>
                  <div className={FORM_FOOTER}>
                    <Button type="button" variant="outline" onClick={handleClose}>
                      Close
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="border-t border-fk-border" />

                  <section className="space-y-3">
                    <h3 className="text-sm font-semibold text-fk-ink">Bill &amp; amount</h3>
                    <p className="text-xs text-fk-muted">
                      Fields marked <span className="text-fk-danger">*</span> are required.
                    </p>
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="alloc-inv" required>Bill</Label>
                        <Select
                          id="alloc-inv"
                          value={invoiceId}
                          onChange={(e) => handleInvoiceChange(e.target.value)}
                          className={FINANCE_MODAL_INPUT_CLASS}
                          required
                        >
                          <option value="">Select bill…</option>
                          {openInvoices.map((inv) => {
                            const out = getInvoiceOutstandingPaise(inv);
                            const invLabel = inv.invoiceNumber || lookupInvoiceNumber(invoiceMap, inv.id);
                            const period = formatBillingPeriod(inv.billingYear, inv.billingMonth);
                            return (
                              <option key={inv.id} value={inv.id}>
                                {invLabel} ({period}) · Due {formatINR(out)}
                              </option>
                            );
                          })}
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="alloc-amt" required>Amount to Apply (INR ₹)</Label>
                        <Input
                          id="alloc-amt"
                          inputMode="decimal"
                          value={amountRupees}
                          onChange={(e) => setAmountRupees(e.target.value)}
                          className={FINANCE_MODAL_INPUT_CLASS}
                          required
                          placeholder="0.00"
                        />
                        {selectedInvoice ? (
                          <p className="text-xs text-fk-muted tabular-nums">
                            Max you can apply: {formatINR(maxAllocatablePaise)} (bill balance{' '}
                            {formatINR(selectedInvoiceOutstandingPaise)})
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </section>

                  <div className={FORM_FOOTER}>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleClose}
                      disabled={submitting}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" disabled={submitting}>
                      {submitting ? 'Applying…' : 'Apply to Bill'}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </form>
      )}
    </Dialog>
  );
}
