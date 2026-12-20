'use client';

import { useMemo, useRef, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { StudentPicker } from '@/components/finance/StudentPicker';
import {
  PAYMENT_STATUS_VARIANTS,
  RECEIPT_STATUS_VARIANTS,
  formatDateShort,
  formatEnumLabel,
  lookupStudentLabel,
  resolveStudentDisplay,
} from '@/components/finance/finance-helpers';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatINR } from '@/lib/money/format';
import { cn } from '@/lib/utils';

const SUB_TABS = [
  {
    id: 'payments',
    label: 'Money Received',
    title: 'Money Received',
    description: 'Apply unallocated payments to monthly bills, view receipts, or reverse posted payments.',
  },
  {
    id: 'receipts',
    label: 'Receipts',
    title: 'Receipts',
    description: 'Payment receipts ready for printing or review.',
  },
  {
    id: 'reversals',
    label: 'Refunds & Reversals',
    title: 'Refunds & Reversals',
    description: 'Full payment reversals recorded by Super Admins.',
  },
];

const PAYMENT_STATUSES = ['POSTED', 'REVERSED'];
const RECEIPT_STATUSES = ['ISSUED', 'VOIDED'];

const STICKY_HEAD_CLASS = 'sticky left-0 z-10 border-r border-fk-border/60 bg-fk-canvas';
const STICKY_CELL_CLASS =
  'sticky left-0 z-10 border-r border-fk-border/60 bg-fk-surface transition group-hover:bg-fk-tint';

function mapGet(lookup, id) {
  if (!lookup || !id) return undefined;
  return lookup instanceof Map ? lookup.get(id) : lookup[id];
}

/**
 * Payments, Receipts, and Reversals tab content rendered inside a single Card
 * with accessible segmented pill sub-tabs (`role="tablist"`, Left/Right keyboard navigation).
 * Top-level `+ Record Payment` action is owned by the page shell (desktop button & mobile FAB).
 *
 * @param {{
 *   payments: {
 *     data: Array<object>,
 *     page: number,
 *     totalPages: number,
 *     total: number,
 *     pageSize: number,
 *     setPage: (page: number) => void,
 *     loading: boolean,
 *     errorMsg?: string,
 *     reload: () => void,
 *   },
 *   receipts: {
 *     data: Array<object>,
 *     page: number,
 *     totalPages: number,
 *     total: number,
 *     pageSize: number,
 *     setPage: (page: number) => void,
 *     loading: boolean,
 *     errorMsg?: string,
 *     reload: () => void,
 *   },
 *   reversals: {
 *     data: Array<object>,
 *     page: number,
 *     totalPages: number,
 *     total: number,
 *     pageSize: number,
 *     setPage: (page: number) => void,
 *     loading: boolean,
 *     errorMsg?: string,
 *     reload: () => void,
 *   },
 *   paymentFilter: { status: string, studentId: string },
 *   onPaymentFilterChange: (next: { status: string, studentId: string }) => void,
 *   receiptFilter: { status: string },
 *   onReceiptFilterChange: (next: { status: string }) => void,
 *   students: Array<{ id: string, fullName?: string, admissionNumber?: string }>,
 *   studentMap: Map<string, object> | Record<string, object>,
 *   paymentMap: Map<string, object> | Record<string, object>,
 *   receiptByPaymentMap: Map<string, object> | Record<string, object>,
 *   totalCollectedPaise?: number,
 *   currentUser?: { id?: string, fullName?: string, phoneNormalized?: string } | null,
 *   isSuperAdmin: boolean,
 *   onViewReceipt: (params: { receiptId?: string, paymentId?: string }) => void,
 *   onAllocate: (payment: object) => void,
 *   onReverse: (payment: object) => void,
 * }} props
 */
export function PaymentsTab({
  payments,
  receipts,
  reversals,
  paymentFilter,
  onPaymentFilterChange,
  receiptFilter,
  onReceiptFilterChange,
  students = [],
  studentMap,
  paymentMap,
  receiptByPaymentMap,
  totalCollectedPaise,
  currentUser,
  isSuperAdmin,
  onViewReceipt,
  onAllocate,
  onReverse,
}) {
  const [activeSubTab, setActiveSubTab] = useState('payments');
  const tabRefs = useRef({});

  const fallbackStudentMap = useMemo(() => {
    const map = new Map();
    for (const st of students) {
      if (st?.id) map.set(st.id, st);
    }
    return map;
  }, [students]);
  const resolvedStudentMap = studentMap ?? fallbackStudentMap;

  const filterStudentLabelRaw = paymentFilter?.studentId
    ? lookupStudentLabel(resolvedStudentMap, paymentFilter.studentId)
    : '';
  const filterStudentLabel = filterStudentLabelRaw !== '—' ? filterStudentLabelRaw : '';

  const resolvedTotalCollectedPaise =
    typeof totalCollectedPaise === 'number'
      ? totalCollectedPaise
      : typeof payments?.meta?.totalCollectedPaise === 'number'
        ? payments.meta.totalCollectedPaise
        : undefined;
  const hasAllFilteredCollected = typeof resolvedTotalCollectedPaise === 'number';
  const isInitialPaymentsLoading = payments.loading && payments.data.length === 0;

  const activeMeta = SUB_TABS.find((t) => t.id === activeSubTab) || SUB_TABS[0];
  const countsById = {
    payments: typeof payments.total === 'number' ? payments.total : null,
    receipts: typeof receipts.total === 'number' ? receipts.total : null,
    reversals: typeof reversals.total === 'number' ? reversals.total : null,
  };

  const paymentActiveFilterCount =
    (paymentFilter?.status ? 1 : 0) + (paymentFilter?.studentId ? 1 : 0);
  const receiptActiveFilterCount = receiptFilter?.status ? 1 : 0;

  function handleTabKeyDown(event) {
    const currentIndex = SUB_TABS.findIndex((tab) => tab.id === activeSubTab);
    let nextIndex = -1;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % SUB_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + SUB_TABS.length) % SUB_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = SUB_TABS.length - 1;
    }
    if (nextIndex === -1) return;
    event.preventDefault();
    const nextTab = SUB_TABS[nextIndex];
    setActiveSubTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  }

  const cardContent = (
    <Card>
      <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
        <div className="min-w-0">
          <CardTitle>{activeMeta.title}</CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            {activeMeta.description}
          </CardDescription>
        </div>

        <div
          role="tablist"
          aria-label="Payments sections"
          className="inline-flex w-full shrink-0 items-center gap-1 overflow-x-auto rounded-lg border border-fk-border bg-fk-canvas p-1 sm:w-auto"
        >
          {SUB_TABS.map((tab) => {
            const isSelected = activeSubTab === tab.id;
            const count = countsById[tab.id];
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`payments-subtab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`payments-panel-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveSubTab(tab.id)}
                onKeyDown={handleTabKeyDown}
                className={cn(
                  'inline-flex flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 focus-visible:ring-offset-1 sm:flex-none',
                  isSelected
                    ? 'bg-fk-surface text-fk-ink shadow-sm ring-1 ring-fk-border'
                    : 'text-fk-muted hover:text-fk-ink'
                )}
              >
                <span>{tab.label}</span>
                {count !== null ? (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-[11px] leading-none tabular-nums',
                      isSelected ? 'bg-fk-blue/10 text-fk-blue-hover' : 'bg-fk-surface text-fk-muted'
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </CardHeader>

      {activeSubTab === 'payments' ? (
        <div
          id="payments-panel-payments"
          role="tabpanel"
          aria-labelledby="payments-subtab-payments"
        >
          <ListControls
            filters={
              <>
                <Select
                  value={paymentFilter?.status || ''}
                  onChange={(e) =>
                    onPaymentFilterChange({
                      status: e.target.value,
                      studentId: paymentFilter?.studentId || '',
                    })
                  }
                  className="h-9 w-full sm:w-40"
                  aria-label="Filter payments by status"
                >
                  <option value="">All statuses</option>
                  {PAYMENT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {formatEnumLabel(status)}
                    </option>
                  ))}
                </Select>
                <StudentPicker
                  value={paymentFilter?.studentId || ''}
                  selectedLabel={filterStudentLabel}
                  onChange={(nextId) =>
                    onPaymentFilterChange({
                      status: paymentFilter?.status || '',
                      studentId: nextId,
                    })
                  }
                  placeholder="All students"
                  aria-label="Filter payments by student"
                  className="w-full sm:w-56"
                />
              </>
            }
            activeFilterCount={paymentActiveFilterCount}
            onClearFilters={() => onPaymentFilterChange({ status: '', studentId: '' })}
            showPagination={false}
          />
          <CardContent className="p-0">
            {payments.loading ? (
              <div className="p-4">
                <LoadingSkeleton rows={4} />
              </div>
            ) : payments.errorMsg ? (
              <div className="p-4">
                <ErrorBanner
                  title="Could not load payments"
                  message={payments.errorMsg}
                  onRetry={payments.reload}
                />
              </div>
            ) : payments.data.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  variant="plain"
                  title="No payments"
                  description="Recorded fee payments will appear here."
                />
              </div>
            ) : (
              <Table variant="plain">
                <TableHeader>
                  <TableRow>
                    <TableHead className={STICKY_HEAD_CLASS}>Date</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Receipt / Ref</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead className="text-right tabular-nums">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.data.map((p) => {
                    const linkedReceipt = mapGet(receiptByPaymentMap, p.id);
                    const receiptNumber =
                      p.receipt?.receiptNumber || linkedReceipt?.receiptNumber || null;
                    const receiptId = p.receipt?.id || linkedReceipt?.id || undefined;
                    const txnRef = p.transactionReference || null;
                    const canAllocate =
                      p.status === 'POSTED' &&
                      (p.unallocatedPaise === undefined || p.unallocatedPaise > 0);
                    const hasAdvance =
                      p.status === 'POSTED' &&
                      typeof p.unallocatedPaise === 'number' &&
                      p.unallocatedPaise > 0;
                    return (
                      <TableRow key={p.id} className="group">
                        <TableCell
                          className={cn(
                            STICKY_CELL_CLASS,
                            'whitespace-nowrap text-xs text-fk-muted tabular-nums'
                          )}
                        >
                          {formatDateShort(p.paymentDate)}
                        </TableCell>
                        <TableCell>
                          <span className="text-fk-ink">
                            {resolveStudentDisplay(p, resolvedStudentMap)}
                          </span>
                        </TableCell>
                        <TableCell>
                          {receiptNumber || txnRef ? (
                            <div>
                              {receiptNumber ? (
                                <div className="font-mono text-xs font-semibold text-fk-ink">
                                  {receiptNumber}
                                </div>
                              ) : null}
                              {txnRef ? (
                                <div className="font-mono text-xs text-fk-muted">{txnRef}</div>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-fk-muted">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-fk-ink">
                          {formatEnumLabel(p.paymentMethod)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <div className="font-semibold text-fk-ink">
                            {formatINR(p.amountPaidPaise)}
                          </div>
                          {hasAdvance ? (
                            <div className="mt-0.5 text-[11px] font-medium text-gold-text">
                              Advance: {formatINR(p.unallocatedPaise)}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Badge variant={PAYMENT_STATUS_VARIANTS[p.status] || 'default'}>
                            {formatEnumLabel(p.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                onViewReceipt(
                                  receiptId
                                    ? { receiptId, paymentId: p.id }
                                    : { paymentId: p.id }
                                )
                              }
                            >
                              View Receipt
                            </Button>
                            {canAllocate ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => onAllocate(p)}
                              >
                                Apply to Bill
                              </Button>
                            ) : null}
                            {isSuperAdmin && p.status === 'POSTED' ? (
                              <Button
                                variant="destructive"
                                size="sm"
                                onClick={() => onReverse(p)}
                              >
                                Reverse
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
          <div className="border-t border-fk-border px-3.5 py-3 sm:px-5">
            <ListPagination
              page={payments.page}
              totalPages={payments.totalPages}
              total={payments.total}
              pageSize={payments.pageSize}
              onPageChange={payments.setPage}
              loading={payments.loading}
            />
          </div>
        </div>
      ) : null}

      {activeSubTab === 'receipts' ? (
        <div
          id="payments-panel-receipts"
          role="tabpanel"
          aria-labelledby="payments-subtab-receipts"
        >
          <ListControls
            filters={
              <>
                <Select
                  value={receiptFilter?.status || ''}
                  onChange={(e) => onReceiptFilterChange({ status: e.target.value })}
                  className="h-9 w-full sm:w-40"
                  aria-label="Filter receipts by status"
                >
                  <option value="">All statuses</option>
                  {RECEIPT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {formatEnumLabel(status)}
                    </option>
                  ))}
                </Select>
              </>
            }
            activeFilterCount={receiptActiveFilterCount}
            onClearFilters={() => onReceiptFilterChange({ status: '' })}
            showPagination={false}
          />
          <CardContent className="p-0">
            {receipts.loading ? (
              <div className="p-4">
                <LoadingSkeleton rows={3} />
              </div>
            ) : receipts.errorMsg ? (
              <div className="p-4">
                <ErrorBanner
                  title="Could not load receipts"
                  message={receipts.errorMsg}
                  onRetry={receipts.reload}
                />
              </div>
            ) : receipts.data.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  variant="plain"
                  title="No receipts"
                  description="Receipts appear automatically when payments are recorded."
                />
              </div>
            ) : (
              <Table variant="plain">
                <TableHeader>
                  <TableRow>
                    <TableHead className={STICKY_HEAD_CLASS}>Receipt #</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Issued</TableHead>
                    <TableHead className="text-right tabular-nums">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {receipts.data.map((r) => (
                    <TableRow key={r.id} className="group">
                      <TableCell
                        className={cn(
                          STICKY_CELL_CLASS,
                          'font-mono text-xs font-semibold text-fk-ink'
                        )}
                      >
                        {r.receiptNumber || '—'}
                      </TableCell>
                      <TableCell className="text-fk-ink">
                        {resolveStudentDisplay(r, resolvedStudentMap)}
                      </TableCell>
                      <TableCell className="text-fk-ink">
                        {formatEnumLabel(r.paymentMethod)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-fk-muted tabular-nums">
                        {formatDateShort(r.issuedDate)}
                      </TableCell>
                      <TableCell className="text-right font-semibold text-fk-ink tabular-nums">
                        {formatINR(r.amountPaidPaise)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={RECEIPT_STATUS_VARIANTS[r.status] || 'default'}>
                          {formatEnumLabel(r.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onViewReceipt({ receiptId: r.id, paymentId: r.paymentId })}
                        >
                          View Receipt
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
          <div className="border-t border-fk-border px-3.5 py-3 sm:px-5">
            <ListPagination
              page={receipts.page}
              totalPages={receipts.totalPages}
              total={receipts.total}
              pageSize={receipts.pageSize}
              onPageChange={receipts.setPage}
              loading={receipts.loading}
            />
          </div>
        </div>
      ) : null}

      {activeSubTab === 'reversals' ? (
        <div
          id="payments-panel-reversals"
          role="tabpanel"
          aria-labelledby="payments-subtab-reversals"
        >
          <CardContent className="border-t border-fk-border p-0">
            {reversals.loading ? (
              <div className="p-4">
                <LoadingSkeleton rows={2} />
              </div>
            ) : reversals.errorMsg ? (
              <div className="p-4">
                <ErrorBanner
                  title="Could not load reversals"
                  message={reversals.errorMsg}
                  onRetry={reversals.reload}
                />
              </div>
            ) : reversals.data.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  variant="plain"
                  title="No refunds or reversals"
                  description="No posted payments have been reversed."
                />
              </div>
            ) : (
              <Table variant="plain">
                <TableHeader>
                  <TableRow>
                    <TableHead className={STICKY_HEAD_CLASS}>Receipt</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead className="text-right tabular-nums">Reversed Amount</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Reversed By</TableHead>
                    <TableHead>Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reversals.data.map((rev) => {
                    const linkedReceipt = mapGet(receiptByPaymentMap, rev.paymentId);
                    const linkedPayment = mapGet(paymentMap, rev.paymentId);
                    const linkedStudentId = linkedPayment?.studentId || linkedReceipt?.studentId;
                    const receiptNumber =
                      rev.receiptNumber || linkedReceipt?.receiptNumber || '—';
                    const paymentMethod =
                      rev.paymentMethod || linkedPayment?.paymentMethod || null;
                    const paymentDate = rev.paymentDate || linkedPayment?.paymentDate || null;
                    const receiptMetaParts = [
                      paymentMethod ? formatEnumLabel(paymentMethod) : null,
                      paymentDate ? formatDateShort(paymentDate) : null,
                    ].filter(Boolean);
                    const studentDisplay = resolveStudentDisplay(
                      rev,
                      resolvedStudentMap,
                      linkedStudentId
                    );
                    const reversedByLabel =
                      rev.reversedByLabel ||
                      (rev.reversedByUserId && currentUser?.id === rev.reversedByUserId
                        ? currentUser.fullName || currentUser.phoneNormalized || '—'
                        : '—');
                    return (
                      <TableRow key={rev.id} className="group">
                        <TableCell className={cn(STICKY_CELL_CLASS, 'whitespace-nowrap')}>
                          <div className="font-mono text-xs font-semibold text-fk-ink">
                            {receiptNumber}
                          </div>
                          {receiptMetaParts.length > 0 ? (
                            <div className="text-[11px] font-normal text-fk-muted">
                              {receiptMetaParts.join(' · ')}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-fk-ink">{studentDisplay}</TableCell>
                        <TableCell className="text-right font-semibold text-fk-danger tabular-nums">
                          {formatINR(rev.reversedAmountPaise)}
                        </TableCell>
                        <TableCell className="min-w-[160px] max-w-xs whitespace-normal text-fk-ink">
                          {rev.reason || '—'}
                        </TableCell>
                        <TableCell className="text-xs text-fk-muted">
                          {reversedByLabel}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-fk-muted tabular-nums">
                          {formatDateShort(rev.createdAt)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
          <div className="border-t border-fk-border px-3.5 py-3 sm:px-5">
            <ListPagination
              page={reversals.page}
              totalPages={reversals.totalPages}
              total={reversals.total}
              pageSize={reversals.pageSize}
              onPageChange={reversals.setPage}
              loading={reversals.loading}
            />
          </div>
        </div>
      ) : null}
    </Card>
  );

  if (!hasAllFilteredCollected) {
    return cardContent;
  }

  return (
    <div className="space-y-3.5 sm:space-y-6">
      <StatStrip
        items={[
          {
            label: 'Total Payments',
            value: isInitialPaymentsLoading ? '—' : payments.total,
            color: 'ink',
          },
          {
            label: 'Collected (All Filtered)',
            value: isInitialPaymentsLoading ? '—' : formatINR(resolvedTotalCollectedPaise),
            color: resolvedTotalCollectedPaise > 0 ? 'green' : 'ink',
          },
          {
            label: 'Receipts',
            value: receipts.loading && receipts.data.length === 0 ? '—' : receipts.total,
            color: 'blue',
          },
          {
            label: 'Refunds / Reversals',
            value: reversals.loading && reversals.data.length === 0 ? '—' : reversals.total,
            color: reversals.total > 0 ? 'danger' : 'ink',
          },
        ]}
      />
      {cardContent}
    </div>
  );
}
