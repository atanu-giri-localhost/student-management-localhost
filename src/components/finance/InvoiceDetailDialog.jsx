'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { EntityFilesPanel } from '@/components/files/entity-files-panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import { cn } from '@/lib/utils';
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

const DETAIL_TABS = [
  { key: 'items', label: 'Items' },
  { key: 'payments', label: 'Payments' },
  { key: 'adjustments', label: 'Discounts & Fines' },
  { key: 'files', label: 'Files' },
];

/**
 * Detail modal for a single invoice showing a Balance Left summary panel with
 * paid-ratio progress bar and segmented tabs for line items, payment allocations,
 * discounts/fines, and lazy-loaded private R2 invoice files.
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
  const idPrefix = useId();
  const tabButtonRefs = useRef(new Map());

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [invoice, setInvoice] = useState(null);
  const [allocations, setAllocations] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [tabState, setTabState] = useState({ invoiceId, tab: 'items' });
  const [filesOpenedFor, setFilesOpenedFor] = useState(null);

  const activeTab = tabState.invoiceId === invoiceId ? tabState.tab : 'items';
  const filesOpened = filesOpenedFor === invoiceId;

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

  function selectTab(nextKey, focusTab = false) {
    setTabState({ invoiceId, tab: nextKey });
    if (nextKey === 'files' && filesOpenedFor !== invoiceId) {
      setFilesOpenedFor(invoiceId);
    }
    if (focusTab) {
      tabButtonRefs.current.get(nextKey)?.focus();
    }
  }

  function handleTabKeyDown(event, currentIndex) {
    let nextIndex = -1;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % DETAIL_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + DETAIL_TABS.length) % DETAIL_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = DETAIL_TABS.length - 1;
    }

    if (nextIndex === -1) return;
    event.preventDefault();
    selectTab(DETAIL_TABS[nextIndex].key, true);
  }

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

  const items = Array.isArray(invoice?.items) ? invoice.items : [];
  const totalBilledPaise = Number(invoice?.totalAmountPaise) || 0;
  const adjustmentTotal = invoice ? Number(invoice.adjustmentsPaise ?? invoice.adjustmentPaise ?? 0) || 0 : 0;
  const netPayablePaise = Number(invoice?.netPayablePaise) || 0;
  const paidPaise = Number(invoice?.paidPaise) || 0;
  const outstandingPaise = Number(invoice?.outstandingPaise) || 0;
  const overdue = isOverdueInvoice(invoice, todayIso);
  const isSettled =
    outstandingPaise <= 0 || (netPayablePaise > 0 && paidPaise >= netPayablePaise);
  const paidPercent = isSettled
    ? 100
    : netPayablePaise > 0
      ? Math.min(100, Math.max(0, Math.round((paidPaise * 100) / netPayablePaise)))
      : 0;
  const balanceToneClass = isSettled
    ? 'text-fk-green'
    : overdue
      ? 'text-fk-danger'
      : 'text-navy';
  const progressFillClass = isSettled
    ? 'bg-fk-green'
    : overdue
      ? 'bg-fk-danger'
      : 'bg-gold';
  const progressLabel = isSettled
    ? 'Paid in full'
    : overdue && paidPaise === 0
      ? 'Overdue · Unpaid'
      : overdue
        ? `${paidPercent}% paid · Overdue`
        : paidPaise > 0
          ? `${paidPercent}% paid`
          : 'Unpaid';

  const tabCounts = {
    items: items.length,
    payments: allocations.length,
    adjustments: adjustments.length,
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={invoice ? `Monthly Bill ${invoice.invoiceNumber}` : 'Monthly Bill Details'}
      titleClassName="text-base sm:text-lg text-navy"
      description={
        invoice
          ? `${resolveStudentName(invoice)} · ${formatBillingPeriod(invoice.billingYear, invoice.billingMonth)} · ${formatFinanceLabel(invoice.invoiceType, INVOICE_TYPE_LABELS)}`
          : 'Loading monthly bill breakdown…'
      }
      className="max-w-3xl"
    >
      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : errorMsg ? (
        <div className="space-y-6">
          <ErrorBanner title="Could not load monthly bill" message={errorMsg} />
          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" onClick={onClose} className="max-sm:min-h-11">
              Close
            </Button>
          </div>
        </div>
      ) : !invoice ? (
        <div className="space-y-6">
          <EmptyState variant="plain" title="Monthly bill not found" />
          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" onClick={onClose} className="max-sm:min-h-11">
              Close
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={INVOICE_STATUS_VARIANTS[invoice.status] || 'default'}>
              {formatFinanceLabel(invoice.status, INVOICE_STATUS_LABELS)}
            </Badge>
            <span className="text-xs font-medium text-fk-muted">
              Due {formatDateShort(invoice.dueDate)}
            </span>
            {overdue ? <Badge variant="danger">Overdue</Badge> : null}
          </div>

          <section
            aria-label="Bill summary"
            className="space-y-3 rounded-xl border border-line bg-cream/50 p-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-fk-muted">
                  Balance Left
                </p>
                <p
                  className={cn(
                    'mt-0.5 text-2xl font-bold leading-tight tracking-tight tabular-nums sm:text-3xl',
                    balanceToneClass
                  )}
                >
                  {formatINR(outstandingPaise)}
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full max-sm:min-h-11 sm:w-auto"
                  onClick={() => onAddAdjustment(invoice)}
                >
                  + Discount / Fine
                </Button>
                {outstandingPaise > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    className="w-full max-sm:min-h-11 sm:w-auto"
                    onClick={() => onRecordPayment(invoice)}
                  >
                    Collect Fee
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-fk-muted">Payment progress</span>
                <span
                  className={cn(
                    'font-semibold tabular-nums',
                    isSettled
                      ? 'text-fk-green'
                      : overdue
                        ? 'text-fk-danger'
                        : 'text-gold-text'
                  )}
                >
                  {progressLabel}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Payment progress"
                aria-valuenow={paidPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 w-full overflow-hidden rounded-full bg-cream-2"
              >
                <div
                  className={cn('h-full rounded-full transition-all duration-300', progressFillClass)}
                  style={{ width: `${paidPercent}%` }}
                />
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 border-t border-line pt-3 sm:grid-cols-4">
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-fk-muted">
                  Billed
                </dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-fk-ink">
                  {formatINR(totalBilledPaise)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-fk-muted">
                  Discounts &amp; Fines
                </dt>
                <dd
                  className={cn(
                    'mt-0.5 text-sm font-semibold tabular-nums',
                    adjustmentTotal !== 0 ? 'text-fk-orange' : 'text-fk-ink'
                  )}
                >
                  {formatINR(adjustmentTotal)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-fk-muted">
                  Total Due
                </dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-navy">
                  {formatINR(netPayablePaise)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-fk-muted">
                  Paid
                </dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-fk-green">
                  {formatINR(paidPaise)}
                </dd>
              </div>
            </dl>
          </section>

          <div className="space-y-4">
            <div
              role="tablist"
              aria-label="Bill details sections"
              className="flex items-center gap-1 overflow-x-auto border-b border-line sm:gap-2"
            >
              {DETAIL_TABS.map((tab, index) => {
                const isActive = activeTab === tab.key;
                const count = tabCounts[tab.key];
                const tabId = `${idPrefix}-tab-${tab.key}`;
                const panelId = `${idPrefix}-panel-${tab.key}`;
                return (
                  <button
                    key={tab.key}
                    ref={(node) => {
                      if (node) {
                        tabButtonRefs.current.set(tab.key, node);
                      } else {
                        tabButtonRefs.current.delete(tab.key);
                      }
                    }}
                    id={tabId}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-controls={panelId}
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => selectTab(tab.key)}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                    className={cn(
                      'inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm transition-colors sm:min-h-10 sm:px-3.5',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold/60',
                      isActive
                        ? 'border-navy font-semibold text-navy'
                        : 'border-transparent font-medium text-fk-muted hover:border-line hover:text-navy'
                    )}
                  >
                    <span>{tab.label}</span>
                    {typeof count === 'number' ? (
                      <span
                        className={cn(
                          'rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums',
                          isActive ? 'bg-navy/10 text-navy' : 'bg-cream-2 text-fk-muted'
                        )}
                      >
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {activeTab === 'items' ? (
              <div
                id={`${idPrefix}-panel-items`}
                role="tabpanel"
                aria-labelledby={`${idPrefix}-tab-items`}
              >
                {items.length === 0 ? (
                  <EmptyState variant="plain" title="No line items recorded" />
                ) : (
                  <>
                    <div className="space-y-2.5 sm:hidden">
                      {items.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-xl border border-line bg-cream/40 p-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-navy">
                                {formatEnumLabel(item.componentCode)}
                              </p>
                              <p className="mt-0.5 break-words text-xs text-fk-muted">
                                {item.description || '—'}
                              </p>
                            </div>
                            <span className="shrink-0 text-sm font-semibold tabular-nums text-fk-ink">
                              {formatINR(item.amountPaise)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="hidden overflow-hidden rounded-lg border border-fk-border sm:block">
                      <Table variant="plain">
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-12 pl-3 pr-2">Sl No</TableHead>
                            <TableHead>Fee Type</TableHead>
                            <TableHead>Description</TableHead>
                            <TableHead className="pr-3 text-right tabular-nums">Amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="text-xs">
                          {items.map((item, i) => (
                            <TableRow key={item.id}>
                              <TableCell className="w-12 pl-3 pr-2 text-fk-muted tabular-nums">
                                {i + 1}
                              </TableCell>
                              <TableCell className="font-medium text-fk-ink">
                                {formatEnumLabel(item.componentCode)}
                              </TableCell>
                              <TableCell className="text-fk-muted">
                                {item.description || '—'}
                              </TableCell>
                              <TableCell className="pr-3 text-right font-semibold tabular-nums text-fk-ink">
                                {formatINR(item.amountPaise)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </>
                )}
              </div>
            ) : null}

            {activeTab === 'payments' ? (
              <div
                id={`${idPrefix}-panel-payments`}
                role="tabpanel"
                aria-labelledby={`${idPrefix}-tab-payments`}
              >
                {allocations.length === 0 ? (
                  <EmptyState
                    variant="plain"
                    title="No payments applied"
                    description="No payments have been applied to this monthly bill yet."
                  />
                ) : (
                  <>
                    <div className="space-y-2.5 sm:hidden">
                      {allocations.map((a) => {
                        const hydratedReceiptNumber =
                          typeof a.receiptNumber === 'string' ? a.receiptNumber.trim() : '';
                        const receiptNumber =
                          hydratedReceiptNumber || resolveReceiptNumber(a.paymentId);
                        const hasReceiptNumber = Boolean(receiptNumber && receiptNumber !== '—');
                        return (
                          <div
                            key={a.id}
                            className="space-y-2.5 rounded-xl border border-line bg-cream/40 p-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-mono text-xs font-semibold text-navy">
                                  {hasReceiptNumber ? receiptNumber : 'Payment'}
                                </p>
                                <p className="mt-0.5 text-xs text-fk-muted">
                                  {formatDateShort(a.createdAt)}
                                </p>
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1">
                                <span className="text-sm font-semibold tabular-nums text-fk-ink">
                                  {formatINR(a.allocatedAmountPaise)}
                                </span>
                                <Badge variant={PAYMENT_STATUS_VARIANTS[a.paymentStatus] || 'default'}>
                                  {formatEnumLabel(a.paymentStatus)}
                                </Badge>
                              </div>
                            </div>
                            {a.paymentId && onViewReceipt ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="w-full max-sm:min-h-11"
                                onClick={() => onViewReceipt(a.paymentId)}
                              >
                                View Receipt
                              </Button>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>

                    <div className="hidden overflow-hidden rounded-lg border border-fk-border sm:block">
                      <Table variant="plain">
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-12 pl-3 pr-2">Sl No</TableHead>
                            <TableHead>Payment</TableHead>
                            <TableHead className="text-right tabular-nums">Applied</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Date</TableHead>
                            <TableHead className="pr-3 text-right">Receipt</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="text-xs">
                          {allocations.map((a, i) => {
                            const hydratedReceiptNumber =
                              typeof a.receiptNumber === 'string' ? a.receiptNumber.trim() : '';
                            const receiptNumber =
                              hydratedReceiptNumber || resolveReceiptNumber(a.paymentId);
                            const hasReceiptNumber = Boolean(receiptNumber && receiptNumber !== '—');
                            return (
                              <TableRow key={a.id}>
                                <TableCell className="w-12 pl-3 pr-2 text-fk-muted tabular-nums">
                                  {i + 1}
                                </TableCell>
                                <TableCell>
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
                                    type="button"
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
                  </>
                )}
              </div>
            ) : null}

            {activeTab === 'adjustments' ? (
              <div
                id={`${idPrefix}-panel-adjustments`}
                role="tabpanel"
                aria-labelledby={`${idPrefix}-tab-adjustments`}
              >
                {adjustments.length === 0 ? (
                  <EmptyState
                    variant="plain"
                    title="No discounts or fines"
                    description="No discounts or fines have been applied to this monthly bill."
                  />
                ) : (
                  <>
                    <div className="space-y-2.5 sm:hidden">
                      {adjustments.map((adj) => (
                        <div
                          key={adj.id}
                          className="space-y-2.5 rounded-xl border border-line bg-cream/40 p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-navy">
                                {formatEnumLabel(adj.adjustmentType)}
                              </p>
                              <p className="mt-0.5 break-words text-xs text-fk-muted">
                                {adj.reason || '—'}
                              </p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                              <span className="text-sm font-semibold tabular-nums text-fk-ink">
                                {formatINR(adj.amountPaise)}
                              </span>
                              <Badge variant={adj.status === 'POSTED' ? 'success' : 'default'}>
                                {formatEnumLabel(adj.status)}
                              </Badge>
                            </div>
                          </div>
                          {adj.status === 'POSTED' ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="w-full max-sm:min-h-11"
                              onClick={() => {
                                onClose();
                                onVoidAdjustment(adj);
                              }}
                            >
                              Cancel
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>

                    <div className="hidden overflow-hidden rounded-lg border border-fk-border sm:block">
                      <Table variant="plain">
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-12 pl-3 pr-2">Sl No</TableHead>
                            <TableHead>Type</TableHead>
                            <TableHead className="text-right tabular-nums">Amount</TableHead>
                            <TableHead>Reason</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="pr-3 text-right">Action</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="text-xs">
                          {adjustments.map((adj, i) => (
                            <TableRow key={adj.id}>
                              <TableCell className="w-12 pl-3 pr-2 text-fk-muted tabular-nums">
                                {i + 1}
                              </TableCell>
                              <TableCell className="text-fk-ink">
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
                                    type="button"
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
                  </>
                )}
              </div>
            ) : null}

            {filesOpened ? (
              <div
                id={`${idPrefix}-panel-files`}
                role="tabpanel"
                aria-labelledby={`${idPrefix}-tab-files`}
                hidden={activeTab !== 'files'}
                className="[&>div]:rounded-none [&>div]:border-0 [&>div]:bg-transparent [&>div]:shadow-none [&>div>div]:px-0 [&>div>div:first-child]:pt-0 [&>div>div:last-child]:pb-0"
              >
                <EntityFilesPanel
                  ownerEntityType="INVOICE"
                  ownerEntityId={invoiceId}
                  photoCategory="DOCUMENT"
                  allowUpload
                  allowDelete
                />
              </div>
            ) : null}
          </div>

          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" onClick={onClose} className="max-sm:min-h-11">
              Close
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
