'use client';

import { useMemo } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StudentPicker } from '@/components/finance/StudentPicker';
import {
  ADJUSTMENT_TYPE_LABELS,
  formatDateShort,
  formatEnumLabel,
  formatFinanceLabel,
  lookupInvoiceNumber,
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

const ADJUSTMENT_STATUS_OPTIONS = ['POSTED', 'VOIDED'];

function signedAmountClass(amountPaise, status) {
  if (status === 'VOIDED') return 'text-fk-muted';
  if (amountPaise < 0) return 'text-fk-green';
  if (amountPaise > 0) return 'text-fk-danger';
  return 'text-fk-ink';
}

/**
 * Fee Adjustments tab showing invoice-scoped waivers, discounts, late fines,
 * and signed corrections with filtering, pagination, and void actions.
 *
 * @param {{
 *   adjustments: {
 *     data: Array<{
 *       id: string,
 *       studentId?: string | null,
 *       invoiceId?: string | null,
 *       adjustmentType: string,
 *       amountPaise: number,
 *       reason?: string | null,
 *       status: string,
 *       createdAt?: string | null,
 *     }>,
 *     loading: boolean,
 *     errorMsg: string,
 *     page: number,
 *     totalPages: number,
 *     total: number,
 *     pageSize: number,
 *     setPage: (nextPage: number) => void,
 *     reload: () => void,
 *   },
 *   filter: { status: string, studentId: string },
 *   onFilterChange: (nextFilter: { status: string, studentId: string }) => void,
 *   students?: Array<{ id: string, fullName: string, admissionNumber?: string | null }>,
 *   studentMap?: Map<string, { fullName?: string, admissionNumber?: string }> | Record<string, { fullName?: string, admissionNumber?: string }>,
 *   invoiceMap?: Map<string, { invoiceNumber?: string }> | Record<string, { invoiceNumber?: string }>,
 *   onAddAdjustment: () => void,
 *   onOpenInvoice: (invoiceId: string) => void,
 *   onVoidAdjustment: (adjustment: object) => void,
 * }} props
 */
export function AdjustmentsTab({
  adjustments,
  filter,
  onFilterChange,
  students = [],
  studentMap,
  invoiceMap,
  onAddAdjustment,
  onOpenInvoice,
  onVoidAdjustment,
}) {
  const statusValue = filter?.status || '';
  const studentIdValue = filter?.studentId || '';
  const activeFilterCount = Number(Boolean(statusValue)) + Number(Boolean(studentIdValue));

  const fallbackStudentMap = useMemo(() => {
    const map = new Map();
    for (const st of students) {
      if (st?.id) map.set(st.id, st);
    }
    return map;
  }, [students]);
  const resolvedStudentMap = studentMap ?? fallbackStudentMap;
  const filterStudentLabelRaw = studentIdValue
    ? lookupStudentLabel(resolvedStudentMap, studentIdValue)
    : '';
  const filterStudentLabel = filterStudentLabelRaw !== '—' ? filterStudentLabelRaw : '';

  function handleClearFilters() {
    onFilterChange({ status: '', studentId: '' });
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="text-lg text-navy">Discounts &amp; Fines</CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Waivers, discounts, late fines, and corrections applied to monthly bills.
          </CardDescription>
        </div>
        <Button
          size="sm"
          className="shrink-0 self-start bg-navy text-white hover:bg-navy-2 max-sm:min-h-[44px] sm:self-auto"
          onClick={() => onAddAdjustment?.()}
        >
          + Add Discount or Fine
        </Button>
      </CardHeader>

      <ListControls
        filters={
          <>
            <Select
              value={statusValue}
              onChange={(e) => onFilterChange({ ...filter, status: e.target.value })}
              className="w-full sm:h-9 sm:w-40"
              aria-label="Filter adjustments by status"
            >
              <option value="">All statuses</option>
              {ADJUSTMENT_STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {formatEnumLabel(status)}
                </option>
              ))}
            </Select>
            <StudentPicker
              value={studentIdValue}
              selectedLabel={filterStudentLabel}
              onChange={(nextId) => onFilterChange({ ...filter, studentId: nextId })}
              placeholder="All students"
              aria-label="Filter adjustments by student"
              className="w-full sm:w-56"
            />
          </>
        }
        activeFilterCount={activeFilterCount}
        onClearFilters={handleClearFilters}
        showPagination={false}
        loading={Boolean(adjustments.isFetching ?? adjustments.loading)}
        refreshing={Boolean(adjustments.isRefreshing)}
      />

      <CardContent className="p-0">
        {adjustments.loading ? (
          <LoadingSkeleton variant="table" rows={5} columns={9} />
        ) : adjustments.errorMsg ? (
          <div className="p-4">
            <ErrorBanner
              title="Could not load discounts or fines"
              message={adjustments.errorMsg}
              onRetry={adjustments.reload}
            />
          </div>
        ) : adjustments.data.length === 0 ? (
          <div className="p-4">
            <EmptyState
              variant="plain"
              title={activeFilterCount > 0 ? 'No matching discounts or fines' : 'No discounts or fines'}
              description={
                activeFilterCount > 0
                  ? 'Try clearing or changing your filters to see more entries.'
                  : 'Waivers, discounts, late fines, and corrections appear here.'
              }
              action={
                activeFilterCount > 0 ? (
                  <Button size="sm" variant="outline" className="max-sm:min-h-[44px]" onClick={handleClearFilters}>
                    Clear filters
                  </Button>
                ) : null
              }
            />
          </div>
        ) : (
          <>
            <div
              className={
                adjustments.isRefreshing
                  ? 'space-y-3 p-4 opacity-60 transition-opacity duration-150 lg:hidden'
                  : 'space-y-3 p-4 transition-opacity duration-150 lg:hidden'
              }
            >
              {adjustments.data.map((adj) => {
                const hydratedInvoiceNumber =
                  typeof adj.invoiceNumber === 'string' ? adj.invoiceNumber.trim() : '';
                const invoiceNumber =
                  hydratedInvoiceNumber || lookupInvoiceNumber(invoiceMap, adj.invoiceId);
                const hasInvoiceNumber = Boolean(invoiceNumber && invoiceNumber !== '—');
                const studentDisplay = resolveStudentDisplay(adj, resolvedStudentMap);
                return (
                  <div
                    key={adj.id}
                    className="space-y-2.5 rounded-xl border border-line bg-cream/40 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-navy">{studentDisplay}</p>
                        <p className="text-xs text-fk-muted">
                          {formatFinanceLabel(adj.adjustmentType, ADJUSTMENT_TYPE_LABELS)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge variant={adj.status === 'POSTED' ? 'success' : 'default'}>
                          {formatEnumLabel(adj.status)}
                        </Badge>
                        <span className={`text-sm font-semibold tabular-nums ${signedAmountClass(adj.amountPaise, adj.status)}`}>
                          {formatINR(adj.amountPaise)}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-fk-ink">{adj.reason || '—'}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fk-muted">
                      <span>{formatDateShort(adj.createdAt)}</span>
                      {adj.invoiceId ? (
                        <button
                          type="button"
                          onClick={() => onOpenInvoice?.(adj.invoiceId)}
                          className="font-mono font-medium text-fk-blue hover:underline"
                        >
                          {hasInvoiceNumber ? invoiceNumber : 'View Bill'}
                        </button>
                      ) : null}
                    </div>
                    {adj.status === 'POSTED' ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        className="w-full max-sm:min-h-[44px]"
                        onClick={() => onVoidAdjustment?.(adj)}
                      >
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <div className="hidden lg:block">
              <Table variant="plain" refreshing={Boolean(adjustments.isRefreshing)}>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sl No</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Bill #</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right tabular-nums">Effect on Bill</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {adjustments.data.map((adj, index) => {
                    const hydratedInvoiceNumber =
                      typeof adj.invoiceNumber === 'string' ? adj.invoiceNumber.trim() : '';
                    const invoiceNumber =
                      hydratedInvoiceNumber || lookupInvoiceNumber(invoiceMap, adj.invoiceId);
                    const hasInvoiceNumber = Boolean(invoiceNumber && invoiceNumber !== '—');
                    const studentDisplay = resolveStudentDisplay(adj, resolvedStudentMap);
                    return (
                      <TableRow key={adj.id}>
                        <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                          {(adjustments.page - 1) * adjustments.pageSize + index + 1}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-fk-ink">
                          {studentDisplay}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {adj.invoiceId ? (
                            <button
                              type="button"
                              onClick={() => onOpenInvoice?.(adj.invoiceId)}
                              className={
                                hasInvoiceNumber
                                  ? 'font-mono text-xs text-fk-blue hover:underline'
                                  : 'text-xs font-medium text-fk-blue hover:underline'
                              }
                            >
                              {hasInvoiceNumber ? invoiceNumber : 'View Bill'}
                            </button>
                          ) : (
                            <span className="text-fk-muted">—</span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <span
                            className={
                              adj.status === 'VOIDED'
                                ? 'text-xs text-fk-muted'
                                : 'text-xs font-medium text-fk-ink'
                            }
                          >
                            {formatFinanceLabel(adj.adjustmentType, ADJUSTMENT_TYPE_LABELS)}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                          <span className={signedAmountClass(adj.amountPaise, adj.status)}>
                            {formatINR(adj.amountPaise)}
                          </span>
                        </TableCell>
                        <TableCell className="min-w-[160px] text-fk-ink">
                          {adj.reason || '—'}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge variant={adj.status === 'POSTED' ? 'success' : 'default'}>
                            {formatEnumLabel(adj.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-fk-muted tabular-nums">
                          {formatDateShort(adj.createdAt)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          {adj.status === 'POSTED' ? (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => onVoidAdjustment?.(adj)}
                            >
                              Cancel
                            </Button>
                          ) : null}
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
          page={adjustments.page}
          totalPages={adjustments.totalPages}
          total={adjustments.total}
          pageSize={adjustments.pageSize}
          onPageChange={adjustments.setPage}
          loading={Boolean(adjustments.isFetching ?? adjustments.loading)}
          refreshing={Boolean(adjustments.isRefreshing)}
        />
      </div>
    </Card>
  );
}
