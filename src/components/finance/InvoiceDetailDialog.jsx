'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import {
  FORM_FOOTER,
  INVOICE_STATUS_LABELS,
  INVOICE_STATUS_VARIANTS,
  INVOICE_TYPE_LABELS,
  PAYMENT_STATUS_VARIANTS,
  formatBillingPeriod,
  formatDateShort,
  formatEnumLabel,
  formatFinanceLabel,
  isOverdueInvoice,
  lookupStudentLabel,
  resolveStudentDisplay,
} from './finance-helpers';

/**
 * Detail modal for a single invoice showing a plain StatStrip summary plus
 * line items, payment allocations, and fee adjustments with action callbacks.
 *
 * @param {{
 *   invoiceId: string,
 *   onClose: () => void,
 *   studentLabel?: (id: string) => string,
 *   studentMap?: Map<string, { fullName?: string, admissionNumber?: string }> | Record<string, { fullName?: string, admissionNumber?: string }>,
 *   receiptNumberForPayment?: (paymentId: string) => string,
 *   todayIso?: string,
 *   onRecordPayment: (invoice: Record<string, any>) => void,
 *   onAddAdjustment: (invoice: Record<string, any>) => void,
 *   onVoidAdjustment: (adjustment: Record<string, any>) => void,
 *   onViewReceipt: (paymentId: string) => void,
 * }} props
 */
export function InvoiceDetailDialog({
  invoiceId,
  onClose,
  studentLabel,
  studentMap,
  receiptNumberForPayment,
  todayIso = todayIsoDate(),
  onRecordPayment,
  onAddAdjustment,
  onVoidAdjustment,
  onViewReceipt,
}) {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [invoice, setInvoice] = useState(null);
  const [allocations, setAllocations] = useState([]);
  const [adjustments, setAdjustments] = useState([]);

  useEffect(() => {
    let cancelled = false;
    apiFetch(`/api/v1/finance/invoices/${encodeURIComponent(invoiceId)}`)
      .then((invRes) => {
        if (cancelled) return;
        const data = invRes?.data ?? null;
        setInvoice(data);
        setAllocations(Array.isArray(data?.allocations) ? data.allocations : []);
        setAdjustments(Array.isArray(data?.adjustments) ? data.adjustments : []);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err?.message || 'Unable to load monthly bill details.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceId]);

  const adjustmentTotal = invoice ? (invoice.adjustmentsPaise ?? invoice.adjustmentPaise ?? 0) : 0;
  const overdue = isOverdueInvoice(invoice, todayIso);

  function resolveStudentName(inv) {
    const hydrated = resolveStudentDisplay(inv, studentMap);
    if (hydrated && hydrated !== '—') return hydrated;
    if (studentLabel && inv?.studentId) return studentLabel(inv.studentId);
    return lookupStudentLabel(studentMap, inv?.studentId);
  }

  function resolveReceiptNumber(paymentId) {
    if (!paymentId) return '—';
    if (receiptNumberForPayment) return receiptNumberForPayment(paymentId) || '—';
    return '—';
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={invoice ? `Monthly Bill ${invoice.invoiceNumber}` : 'Monthly Bill Details'}
      titleClassName="text-base"
      description={
        invoice
          ? `${resolveStudentName(invoice)} · ${formatBillingPeriod(invoice.billingYear, invoice.billingMonth)} · ${formatFinanceLabel(invoice.invoiceType, INVOICE_TYPE_LABELS)}`
          : 'Loading monthly bill breakdown…'
      }
      className="max-w-2xl"
    >
      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : errorMsg ? (
        <div className="space-y-6">
          <ErrorBanner title="Could not load monthly bill" message={errorMsg} />
          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      ) : !invoice ? (
        <div className="space-y-6">
          <EmptyState variant="plain" title="Monthly bill not found" />
          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={INVOICE_STATUS_VARIANTS[invoice.status] || 'default'}>
                  {formatFinanceLabel(invoice.status, INVOICE_STATUS_LABELS)}
                </Badge>
                <span className="text-xs text-fk-muted">
                  Due {formatDateShort(invoice.dueDate)}
                  {overdue ? (
                    <span className="ml-1.5 font-medium text-fk-danger">· Overdue</span>
                  ) : null}
                </span>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => onAddAdjustment(invoice)}>
                  + Discount / Fine
                </Button>
                {invoice.outstandingPaise > 0 ? (
                  <Button size="sm" onClick={() => onRecordPayment(invoice)}>
                    Collect Fee
                  </Button>
                ) : null}
              </div>
            </div>

            <StatStrip
              variant="plain"
              items={[
                { label: 'Billed', value: formatINR(invoice.totalAmountPaise), color: 'ink' },
                { label: 'Discounts & Fines', value: formatINR(adjustmentTotal), color: 'orange' },
                { label: 'Total Due', value: formatINR(invoice.netPayablePaise), color: 'blue' },
                { label: 'Paid', value: formatINR(invoice.paidPaise), color: 'green' },
                { label: 'Balance Left', value: formatINR(invoice.outstandingPaise), color: 'danger' },
              ]}
            />
          </section>

          <div className="border-t border-fk-border" />

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-fk-ink">
              Line Items ({invoice.items?.length || 0})
            </h3>
            {!invoice.items || invoice.items.length === 0 ? (
              <p className="text-xs text-fk-muted">No line items recorded.</p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-fk-border">
                <Table variant="plain">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-3">Fee Type</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="pr-3 text-right tabular-nums">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs">
                    {invoice.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="pl-3 font-medium text-fk-ink">
                          {formatEnumLabel(item.componentCode)}
                        </TableCell>
                        <TableCell className="text-fk-muted">{item.description || '—'}</TableCell>
                        <TableCell className="pr-3 text-right font-semibold tabular-nums text-fk-ink">
                          {formatINR(item.amountPaise)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>

          <div className="border-t border-fk-border" />

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-fk-ink">
              Payments Applied ({allocations.length})
            </h3>
            {allocations.length === 0 ? (
              <p className="text-xs text-fk-muted">
                No payments applied to this monthly bill yet.
              </p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-fk-border">
                <Table variant="plain">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-3">Payment</TableHead>
                      <TableHead className="text-right tabular-nums">Applied</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead className="pr-3 text-right">Receipt</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs">
                    {allocations.map((a) => {
                      const hydratedReceiptNumber =
                        typeof a.receiptNumber === 'string' ? a.receiptNumber.trim() : '';
                      const receiptNumber =
                        hydratedReceiptNumber || resolveReceiptNumber(a.paymentId);
                      const hasReceiptNumber = Boolean(receiptNumber && receiptNumber !== '—');
                      return (
                        <TableRow key={a.id}>
                          <TableCell className="pl-3">
                            {hasReceiptNumber ? (
                              a.paymentId && onViewReceipt ? (
                                <button
                                  type="button"
                                  onClick={() => onViewReceipt(a.paymentId)}
                                  className="font-mono text-xs font-medium text-fk-blue hover:underline"
                                >
                                  {receiptNumber}
                                </button>
                              ) : (
                                <span className="font-mono text-fk-ink">{receiptNumber}</span>
                              )
                            ) : a.paymentId && onViewReceipt ? (
                              <button
                                type="button"
                                onClick={() => onViewReceipt(a.paymentId)}
                                className="text-xs font-medium text-fk-blue hover:underline"
                              >
                                View receipt
                              </button>
                            ) : (
                              <span className="text-fk-muted">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums text-fk-ink">
                            {formatINR(a.allocatedAmountPaise)}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={PAYMENT_STATUS_VARIANTS[a.paymentStatus] || 'default'}
                            >
                              {formatEnumLabel(a.paymentStatus)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-fk-muted">
                            {formatDateShort(a.createdAt)}
                          </TableCell>
                          <TableCell className="pr-3 text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => onViewReceipt(a.paymentId)}
                            >
                              View
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>

          <div className="border-t border-fk-border" />

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-fk-ink">
              Discounts &amp; Fines ({adjustments.length})
            </h3>
            {adjustments.length === 0 ? (
              <p className="text-xs text-fk-muted">
                No discounts or fines applied to this monthly bill.
              </p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-fk-border">
                <Table variant="plain">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-3">Type</TableHead>
                      <TableHead className="text-right tabular-nums">Amount</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="pr-3 text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs">
                    {adjustments.map((adj) => (
                      <TableRow key={adj.id}>
                        <TableCell className="pl-3 text-fk-ink">
                          {formatEnumLabel(adj.adjustmentType)}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums text-fk-ink">
                          {formatINR(adj.amountPaise)}
                        </TableCell>
                        <TableCell className="text-fk-muted">{adj.reason || '—'}</TableCell>
                        <TableCell>
                          <Badge variant={adj.status === 'POSTED' ? 'success' : 'default'}>
                            {formatEnumLabel(adj.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="pr-3 text-right">
                          {adj.status === 'POSTED' ? (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => {
                                onClose();
                                onVoidAdjustment(adj);
                              }}
                            >
                              Cancel
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>

          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
