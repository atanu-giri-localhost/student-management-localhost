'use client';

import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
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
import { PortalTabs } from '@/components/layout/portal-tabs';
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

  const subTabs = SUB_TABS.map((tab) => ({
    key: tab.id,
    label: tab.label,
    count: countsById[tab.id] ?? undefined,
  }));

  return (
    <div className="space-y-5 lg:space-y-6">
      <section aria-label="Payments summary" className="grid grid-cols-2 gap-3 lg:gap-4">
        <StatCard
          label="Total Payments"
          loading={isInitialPaymentsLoading}
          value={payments.total}
          sub="Matching current filters"
        />
        <StatCard
          label="Collected"
          loading={isInitialPaymentsLoading}
          value={hasAllFilteredCollected ? formatINR(resolvedTotalCollectedPaise) : '—'}
          tone={
            hasAllFilteredCollected && resolvedTotalCollectedPaise > 0 ? 'green' : 'navy'
          }
          sub="Across all filtered payments"
        />
      </section>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-lg text-navy">{activeMeta.title}</CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            {activeMeta.description}
          </CardDescription>
        </CardHeader>

        <div className="px-4 sm:px-5">
          <PortalTabs
            tabs={subTabs}
            activeKey={activeSubTab}
            onChange={setActiveSubTab}
            ariaLabel="Payments sections"
          />
        </div>

        {activeSubTab === 'payments' ? (
          <div id="payments-panel-payments" role="tabpanel">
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
                    className="w-full sm:h-9 sm:w-40"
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
              loading={Boolean(payments.isFetching ?? payments.loading)}
              refreshing={Boolean(payments.isRefreshing)}
              showPagination={false}
            />
            <CardContent className="p-0">
              {payments.loading ? (
                <LoadingSkeleton variant="table" rows={5} columns={8} />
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
                <>
                  <div
                    className={cn(
                      'space-y-3 p-4 transition-opacity duration-150 lg:hidden',
                      payments.isRefreshing && 'opacity-60'
                    )}
                  >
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
                        <div
                          key={p.id}
                          className="space-y-2.5 rounded-xl border border-line bg-cream/40 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-navy">
                                {resolveStudentDisplay(p, resolvedStudentMap)}
                              </p>
                              <p className="text-xs text-fk-muted">
                                {formatDateShort(p.paymentDate)} · {formatEnumLabel(p.paymentMethod)}
                              </p>
                            </div>
                            <Badge variant={PAYMENT_STATUS_VARIANTS[p.status] || 'default'} className="shrink-0">
                              {formatEnumLabel(p.status)}
                            </Badge>
                          </div>

                          <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line pt-2.5">
                            <div className="text-xs text-fk-muted">
                              {receiptNumber ? (
                                <span className="font-mono font-semibold text-fk-ink">
                                  {receiptNumber}
                                </span>
                              ) : null}
                              {receiptNumber && txnRef ? ' · ' : null}
                              {txnRef ? <span className="font-mono">{txnRef}</span> : null}
                              {!receiptNumber && !txnRef ? 'No receipt ref' : null}
                            </div>
                            <div className="text-right tabular-nums">
                              <p className="font-semibold text-navy">{formatINR(p.amountPaidPaise)}</p>
                              {hasAdvance ? (
                                <p className="text-[11px] font-medium text-gold-text">
                                  Advance: {formatINR(p.unallocatedPaise)}
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              className="flex-1 max-sm:min-h-[44px]"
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
                                className="flex-1 max-sm:min-h-[44px]"
                                onClick={() => onAllocate(p)}
                              >
                                Apply to Bill
                              </Button>
                            ) : null}
                            {isSuperAdmin && p.status === 'POSTED' ? (
                              <Button
                                variant="destructive"
                                size="sm"
                                className="w-full max-sm:min-h-[44px]"
                                onClick={() => onReverse(p)}
                              >
                                Reverse
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="hidden lg:block">
                    <Table variant="plain" refreshing={Boolean(payments.isRefreshing)}>
                      <TableHeader>
                        <TableRow>
                          <TableHead className={cn(STICKY_HEAD_CLASS, 'w-14 pl-5 pr-2')}>
                            Sl No
                          </TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Student</TableHead>
                          <TableHead>Receipt / Ref</TableHead>
                          <TableHead>Method</TableHead>
                          <TableHead className="text-right tabular-nums">Amount</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {payments.data.map((p, i) => {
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
                                  'w-14 pl-5 pr-2 text-fk-muted tabular-nums'
                                )}
                              >
                                {(payments.page - 1) * payments.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-xs text-fk-muted tabular-nums">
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
                  </div>
                </>
              )}
            </CardContent>
            <div className="border-t border-fk-border px-4 py-3 sm:px-5">
              <ListPagination
                page={payments.page}
                totalPages={payments.totalPages}
                total={payments.total}
                pageSize={payments.pageSize}
                onPageChange={payments.setPage}
                loading={Boolean(payments.isFetching ?? payments.loading)}
                refreshing={Boolean(payments.isRefreshing)}
              />
            </div>
          </div>
        ) : null}

        {activeSubTab === 'receipts' ? (
          <div id="payments-panel-receipts" role="tabpanel">
            <ListControls
              filters={
                <>
                  <Select
                    value={receiptFilter?.status || ''}
                    onChange={(e) => onReceiptFilterChange({ status: e.target.value })}
                    className="w-full sm:h-9 sm:w-40"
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
              loading={Boolean(receipts.isFetching ?? receipts.loading)}
              refreshing={Boolean(receipts.isRefreshing)}
              showPagination={false}
            />
            <CardContent className="p-0">
              {receipts.loading ? (
                <LoadingSkeleton variant="table" rows={5} columns={8} />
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
                <>
                  <div
                    className={cn(
                      'space-y-3 p-4 transition-opacity duration-150 lg:hidden',
                      receipts.isRefreshing && 'opacity-60'
                    )}
                  >
                    {receipts.data.map((r) => (
                      <div
                        key={r.id}
                        className="space-y-2.5 rounded-xl border border-line bg-cream/40 p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-semibold text-fk-ink">
                              {r.receiptNumber || '—'}
                            </p>
                            <p className="mt-0.5 truncate font-semibold text-navy">
                              {resolveStudentDisplay(r, resolvedStudentMap)}
                            </p>
                            <p className="text-xs text-fk-muted">
                              {formatDateShort(r.issuedDate)} · {formatEnumLabel(r.paymentMethod)}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <Badge variant={RECEIPT_STATUS_VARIANTS[r.status] || 'default'}>
                              {formatEnumLabel(r.status)}
                            </Badge>
                            <span className="font-semibold tabular-nums text-navy">
                              {formatINR(r.amountPaidPaise)}
                            </span>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="w-full max-sm:min-h-[44px]"
                          onClick={() => onViewReceipt({ receiptId: r.id, paymentId: r.paymentId })}
                        >
                          View Receipt
                        </Button>
                      </div>
                    ))}
                  </div>

                  <div className="hidden lg:block">
                    <Table variant="plain" refreshing={Boolean(receipts.isRefreshing)}>
                      <TableHeader>
                        <TableRow>
                          <TableHead className={cn(STICKY_HEAD_CLASS, 'w-14 pl-5 pr-2')}>
                            Sl No
                          </TableHead>
                          <TableHead>Receipt #</TableHead>
                          <TableHead>Student</TableHead>
                          <TableHead>Method</TableHead>
                          <TableHead>Issued</TableHead>
                          <TableHead className="text-right tabular-nums">Amount</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {receipts.data.map((r, i) => (
                          <TableRow key={r.id} className="group">
                            <TableCell
                              className={cn(
                                STICKY_CELL_CLASS,
                                'w-14 pl-5 pr-2 text-fk-muted tabular-nums'
                              )}
                            >
                              {(receipts.page - 1) * receipts.pageSize + i + 1}
                            </TableCell>
                            <TableCell className="font-mono text-xs font-semibold text-fk-ink">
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
                  </div>
                </>
              )}
            </CardContent>
            <div className="border-t border-fk-border px-4 py-3 sm:px-5">
              <ListPagination
                page={receipts.page}
                totalPages={receipts.totalPages}
                total={receipts.total}
                pageSize={receipts.pageSize}
                onPageChange={receipts.setPage}
                loading={Boolean(receipts.isFetching ?? receipts.loading)}
                refreshing={Boolean(receipts.isRefreshing)}
              />
            </div>
          </div>
        ) : null}

        {activeSubTab === 'reversals' ? (
          <div id="payments-panel-reversals" role="tabpanel">
            <CardContent className="p-0">
              {reversals.loading ? (
                <LoadingSkeleton variant="table" rows={5} columns={7} />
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
                <>
                  <div
                    className={cn(
                      'space-y-3 p-4 transition-opacity duration-150 lg:hidden',
                      reversals.isRefreshing && 'opacity-60'
                    )}
                  >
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
                        <div
                          key={rev.id}
                          className="space-y-2 rounded-xl border border-line bg-cream/40 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-mono text-xs font-semibold text-fk-ink">
                                {receiptNumber}
                              </p>
                              <p className="mt-0.5 truncate font-semibold text-navy">
                                {studentDisplay}
                              </p>
                              {receiptMetaParts.length > 0 ? (
                                <p className="text-[11px] text-fk-muted">
                                  {receiptMetaParts.join(' · ')}
                                </p>
                              ) : null}
                            </div>
                            <span className="shrink-0 font-semibold tabular-nums text-fk-danger">
                              {formatINR(rev.reversedAmountPaise)}
                            </span>
                          </div>
                          <p className="text-xs text-fk-ink">{rev.reason || '—'}</p>
                          <p className="text-[11px] text-fk-muted">
                            Reversed by {reversedByLabel} · {formatDateShort(rev.createdAt)}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <div className="hidden lg:block">
                    <Table variant="plain" refreshing={Boolean(reversals.isRefreshing)}>
                      <TableHeader>
                        <TableRow>
                          <TableHead className={cn(STICKY_HEAD_CLASS, 'w-14 pl-5 pr-2')}>
                            Sl No
                          </TableHead>
                          <TableHead>Receipt</TableHead>
                          <TableHead>Student</TableHead>
                          <TableHead className="text-right tabular-nums">Reversed Amount</TableHead>
                          <TableHead>Reason</TableHead>
                          <TableHead>Reversed By</TableHead>
                          <TableHead>Date</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {reversals.data.map((rev, i) => {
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
                              <TableCell
                                className={cn(
                                  STICKY_CELL_CLASS,
                                  'w-14 pl-5 pr-2 text-fk-muted tabular-nums'
                                )}
                              >
                                {(reversals.page - 1) * reversals.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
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
                  </div>
                </>
              )}
            </CardContent>
            <div className="border-t border-fk-border px-4 py-3 sm:px-5">
              <ListPagination
                page={reversals.page}
                totalPages={reversals.totalPages}
                total={reversals.total}
                pageSize={reversals.pageSize}
                onPageChange={reversals.setPage}
                loading={Boolean(reversals.isFetching ?? reversals.loading)}
                refreshing={Boolean(reversals.isRefreshing)}
              />
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
