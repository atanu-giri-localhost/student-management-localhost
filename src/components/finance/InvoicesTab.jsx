'use client';

import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChevronDownIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { todayIsoDate } from '@/lib/dates/format';
import { formatINR } from '@/lib/money/format';
import { StudentPicker } from './StudentPicker';
import {
  INVOICE_STATUS_LABELS,
  INVOICE_STATUS_VARIANTS,
  INVOICE_TYPE_LABELS,
  MONTHS,
  formatBillingPeriod,
  formatDateShort,
  formatFinanceLabel,
  isOverdueInvoice,
  lookupClassLabel,
  lookupStudentLabel,
  resolveStudentDisplay,
} from './finance-helpers';

const EMPTY_INVOICE_FILTERS = {
  status: '',
  overdue: '',
  classId: '',
  studentId: '',
  billingMonth: '',
  billingYear: '',
};

const FILTER_KEYS = ['status', 'overdue', 'classId', 'studentId', 'billingMonth', 'billingYear'];
const HIDDEN_FILTER_KEYS = ['overdue', 'billingMonth', 'billingYear'];

function computeInvoiceAmounts(inv) {
  const netPayable =
    typeof inv.netPayablePaise === 'number' ? inv.netPayablePaise : inv.totalAmountPaise || 0;
  const paid = typeof inv.paidPaise === 'number' ? inv.paidPaise : 0;
  const outstanding =
    typeof inv.outstandingPaise === 'number'
      ? inv.outstandingPaise
      : inv.status === 'PAID'
        ? 0
        : Math.max(0, netPayable - paid);
  return { netPayable, paid, outstanding };
}

function buildLookupMap(items) {
  const map = new Map();
  for (const item of items) {
    if (item?.id) map.set(item.id, item);
  }
  return map;
}

/**
 * Admin Finance — Invoices & Billing tab.
 * Renders server-backed summary StatCard tiles above the main invoice ledger card.
 *
 * @param {{
 *   invoices: {
 *     data: Array<Record<string, any>>,
 *     loading: boolean,
 *     errorMsg: string,
 *     reload: () => void,
 *     page: number,
 *     totalPages: number,
 *     total: number,
 *     pageSize: number,
 *     setPage: (page: number) => void,
 *   },
 *   filters: {
 *     status: string,
 *     overdue: string,
 *     classId: string,
 *     studentId: string,
 *     billingMonth: string,
 *     billingYear: string,
 *   },
 *   onFiltersChange: (nextFilters: {
 *     status: string,
 *     overdue: string,
 *     classId: string,
 *     studentId: string,
 *     billingMonth: string,
 *     billingYear: string,
 *   }) => void,
 *   onClearFilters?: () => void,
 *   classes?: Array<{ id: string, name: string, section?: string | null }>,
 *   students?: Array<{ id: string, fullName: string, admissionNumber: string }>,
 *   studentMap?: Map<string, { fullName?: string, admissionNumber?: string }> | Record<string, { fullName?: string, admissionNumber?: string }>,
 *   classMap?: Map<string, { name?: string, section?: string | null }> | Record<string, { name?: string, section?: string | null }>,
 *   totalOutstandingPaise?: number,
 *   todayIso?: string,
 *   onSelectInvoice: (invoiceId: string) => void,
 *   onPayInvoice: (ctx: {
 *     studentId: string,
 *     studentName?: string,
 *     initialInvoiceId: string,
 *     outstandingPaise: number,
 *   }) => void,
 * }} props
 */
export function InvoicesTab({
  invoices,
  filters,
  onFiltersChange,
  onClearFilters,
  classes = [],
  students = [],
  studentMap,
  classMap,
  totalOutstandingPaise,
  todayIso = todayIsoDate(),
  onSelectInvoice,
  onPayInvoice,
}) {
  const rows = invoices.data;
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const fallbackStudentMap = useMemo(() => buildLookupMap(students), [students]);
  const fallbackClassMap = useMemo(() => buildLookupMap(classes), [classes]);
  const resolvedStudentMap = studentMap ?? fallbackStudentMap;
  const resolvedClassMap = classMap ?? fallbackClassMap;

  const activeFilterCount = FILTER_KEYS.reduce(
    (count, key) => (String(filters?.[key] ?? '').trim() !== '' ? count + 1 : count),
    0
  );
  const hiddenActiveFilterCount = HIDDEN_FILTER_KEYS.reduce(
    (count, key) => (String(filters?.[key] ?? '').trim() !== '' ? count + 1 : count),
    0
  );

  const isInitialLoading = invoices.loading && rows.length === 0;

  function updateFilter(key, value) {
    onFiltersChange?.({ ...filters, [key]: value });
  }

  function handleClear() {
    if (typeof onClearFilters === 'function') {
      onClearFilters();
    } else {
      onFiltersChange?.({ ...EMPTY_INVOICE_FILTERS });
    }
  }

  const filterStudentLabelRaw = filters.studentId
    ? lookupStudentLabel(resolvedStudentMap, filters.studentId)
    : '';
  const filterStudentLabel = filterStudentLabelRaw !== '—' ? filterStudentLabelRaw : '';

  const resolvedTotalOutstandingPaise =
    typeof totalOutstandingPaise === 'number'
      ? totalOutstandingPaise
      : typeof invoices?.meta?.totalOutstandingPaise === 'number'
        ? invoices.meta.totalOutstandingPaise
        : undefined;
  const hasAllFilteredOutstanding = typeof resolvedTotalOutstandingPaise === 'number';

  return (
    <div className="space-y-5 lg:space-y-6">
      <section aria-label="Bills summary" className="grid grid-cols-2 gap-3 lg:gap-4">
        <StatCard
          label="Total Bills"
          loading={isInitialLoading}
          value={invoices.total}
          sub="Matching current filters"
        />
        <StatCard
          label="Outstanding"
          loading={isInitialLoading}
          value={hasAllFilteredOutstanding ? formatINR(resolvedTotalOutstandingPaise) : '—'}
          tone={
            hasAllFilteredOutstanding && resolvedTotalOutstandingPaise > 0
              ? 'danger'
              : hasAllFilteredOutstanding
                ? 'green'
                : 'navy'
          }
          sub="Across all filtered bills"
        />
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg text-navy">Monthly Bills</CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Click any bill to view fee items, payments, and discounts or fines.
          </CardDescription>
        </CardHeader>

        <ListControls
          filters={
            <>
              <StudentPicker
                value={filters.studentId}
                selectedLabel={filterStudentLabel}
                onChange={(nextId) => updateFilter('studentId', nextId)}
                placeholder="All students"
                aria-label="Filter bills by student"
                className="w-full sm:w-56"
              />
              <Select
                value={filters.status}
                onChange={(e) => updateFilter('status', e.target.value)}
                className="w-full sm:h-9 sm:w-40"
                aria-label="Filter bills by status"
              >
                <option value="">All statuses</option>
                <option value="UNPAID">{formatFinanceLabel('UNPAID', INVOICE_STATUS_LABELS)}</option>
                <option value="PARTIALLY_PAID">
                  {formatFinanceLabel('PARTIALLY_PAID', INVOICE_STATUS_LABELS)}
                </option>
                <option value="PAID">{formatFinanceLabel('PAID', INVOICE_STATUS_LABELS)}</option>
              </Select>
              <Select
                value={filters.classId}
                onChange={(e) => updateFilter('classId', e.target.value)}
                className="w-full sm:h-9 sm:w-44"
                aria-label="Filter bills by class"
              >
                <option value="">All classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : '—'}
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={showMoreFilters}
                aria-controls="invoices-more-filters"
                onClick={() => setShowMoreFilters((prev) => !prev)}
                className="justify-between gap-1.5 whitespace-nowrap max-sm:min-h-[44px] sm:h-9 sm:justify-center"
              >
                <span>
                  {hiddenActiveFilterCount > 0
                    ? `More filters (${hiddenActiveFilterCount})`
                    : 'More filters'}
                </span>
                <ChevronDownIcon
                  className={
                    showMoreFilters
                      ? 'h-4 w-4 rotate-180 transition-transform'
                      : 'h-4 w-4 transition-transform'
                  }
                />
              </Button>
            </>
          }
          activeFilterCount={activeFilterCount}
          onClearFilters={handleClear}
          loading={Boolean(invoices.isFetching ?? invoices.loading)}
          refreshing={Boolean(invoices.isRefreshing)}
          showPagination={false}
        />

        {showMoreFilters ? (
          <div
            id="invoices-more-filters"
            className="grid grid-cols-1 gap-2 border-b border-fk-border bg-cream/40 px-4 py-3 sm:flex sm:flex-wrap sm:items-center sm:px-5"
          >
            <Select
              value={filters.overdue}
              onChange={(e) => updateFilter('overdue', e.target.value)}
              className="w-full sm:h-9 sm:w-40"
              aria-label="Filter bills by overdue"
            >
              <option value="">All due states</option>
              <option value="true">Overdue only</option>
              <option value="false">Not overdue</option>
            </Select>
            <Select
              value={filters.billingMonth}
              onChange={(e) => updateFilter('billingMonth', e.target.value)}
              className="w-full sm:h-9 sm:w-36"
              aria-label="Filter bills by billing month"
            >
              <option value="">All months</option>
              {MONTHS.map((m) => (
                <option key={m.value} value={String(m.value)}>
                  {m.label}
                </option>
              ))}
            </Select>
            <Input
              type="number"
              min="2000"
              max="2100"
              value={filters.billingYear}
              onChange={(e) => updateFilter('billingYear', e.target.value)}
              placeholder="Year"
              aria-label="Filter bills by billing year"
              className="w-full sm:h-9 sm:w-28"
            />
          </div>
        ) : null}

        <CardContent className="p-0">
          {invoices.loading ? (
            <LoadingSkeleton variant="table" rows={5} columns={10} />
          ) : invoices.errorMsg ? (
            <div className="p-4">
              <ErrorBanner
                title="Could not load monthly bills"
                message={invoices.errorMsg}
                onRetry={invoices.reload}
              />
            </div>
          ) : rows.length === 0 ? (
            <div className="p-4">
              <EmptyState
                variant="plain"
                title="No monthly bills found"
                description={
                  activeFilterCount > 0
                    ? 'Try clearing filters to see all generated bills.'
                    : 'Use Make Monthly Bills to generate bills for a class or individual student.'
                }
                action={
                  activeFilterCount > 0 ? (
                    <Button variant="outline" size="sm" className="max-sm:min-h-[44px]" onClick={handleClear}>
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
                  invoices.isRefreshing
                    ? 'space-y-3 p-4 opacity-60 transition-opacity duration-150 lg:hidden'
                    : 'space-y-3 p-4 transition-opacity duration-150 lg:hidden'
                }
              >
                {rows.map((inv) => {
                  const { netPayable, paid, outstanding } = computeInvoiceAmounts(inv);
                  const overdue = isOverdueInvoice(inv, todayIso);
                  const studentDisplay = resolveStudentDisplay(inv, resolvedStudentMap);
                  const hydratedClass =
                    typeof inv.className === 'string' ? inv.className.trim() : '';
                  const classDisplay =
                    hydratedClass ||
                    (inv.classId ? lookupClassLabel(resolvedClassMap, inv.classId) : '—');

                  return (
                    <div
                      key={inv.id}
                      className="sms-cv-row space-y-2.5 rounded-xl border border-line bg-cream/40 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onSelectInvoice(inv.id)}
                            className="font-mono text-xs font-semibold text-fk-blue hover:underline"
                          >
                            {inv.invoiceNumber || '—'}
                          </button>
                          <p className="mt-0.5 truncate font-semibold text-navy">
                            {studentDisplay}
                          </p>
                          <p className="text-xs text-fk-muted">
                            {classDisplay !== '—' ? `${classDisplay} · ` : ''}
                            {formatBillingPeriod(inv.billingYear, inv.billingMonth)} ·{' '}
                            {formatFinanceLabel(inv.invoiceType, INVOICE_TYPE_LABELS)}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <Badge variant={INVOICE_STATUS_VARIANTS[inv.status] || 'default'}>
                            {formatFinanceLabel(inv.status, INVOICE_STATUS_LABELS)}
                          </Badge>
                          {overdue ? (
                            <span className="text-[11px] font-medium text-fk-danger">Overdue</span>
                          ) : null}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 border-t border-line pt-2.5 text-xs">
                        <div>
                          <p className="text-[11px] text-fk-muted">Due</p>
                          <p className="font-semibold tabular-nums text-fk-ink">
                            {formatINR(netPayable)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-fk-muted">Paid</p>
                          <p className="font-medium tabular-nums text-fk-green">
                            {formatINR(paid)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-fk-muted">Balance</p>
                          <p
                            className={
                              outstanding > 0
                                ? 'font-semibold tabular-nums text-fk-danger'
                                : 'font-semibold tabular-nums text-fk-ink'
                            }
                          >
                            {formatINR(outstanding)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-fk-muted">
                        <span>Due date: {formatDateShort(inv.dueDate)}</span>
                      </div>

                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1 max-sm:min-h-[44px]"
                          onClick={() => onSelectInvoice(inv.id)}
                        >
                          Details
                        </Button>
                        {outstanding > 0 ? (
                          <Button
                            size="sm"
                            className="flex-1 max-sm:min-h-[44px]"
                            onClick={() =>
                              onPayInvoice({
                                studentId: inv.studentId,
                                studentName: studentDisplay === '—' ? undefined : studentDisplay,
                                initialInvoiceId: inv.id,
                                outstandingPaise: outstanding,
                              })
                            }
                          >
                            Collect
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden lg:block">
                <Table variant="plain" refreshing={Boolean(invoices.isRefreshing)}>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="sticky left-0 z-10 w-14 border-r border-fk-border/60 bg-fk-canvas pl-5 pr-2">
                        Sl No
                      </TableHead>
                      <TableHead>Bill #</TableHead>
                      <TableHead>Student</TableHead>
                      <TableHead>Month / Type</TableHead>
                      <TableHead className="text-right tabular-nums">Amount Due</TableHead>
                      <TableHead className="text-right tabular-nums">Paid</TableHead>
                      <TableHead className="text-right tabular-nums">Balance Left</TableHead>
                      <TableHead>Due Date</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="pr-5 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((inv, i) => {
                      const { netPayable, paid, outstanding } = computeInvoiceAmounts(inv);
                      const overdue = isOverdueInvoice(inv, todayIso);
                      const studentDisplay = resolveStudentDisplay(inv, resolvedStudentMap);
                      const hydratedClass =
                        typeof inv.className === 'string' ? inv.className.trim() : '';
                      const classDisplay =
                        hydratedClass ||
                        (inv.classId ? lookupClassLabel(resolvedClassMap, inv.classId) : '—');

                      return (
                        <TableRow key={inv.id} className="group">
                          <TableCell className="sticky left-0 z-10 w-14 border-r border-fk-border/60 bg-fk-surface pl-5 pr-2 text-fk-muted tabular-nums transition group-hover:bg-fk-tint">
                            {(invoices.page - 1) * invoices.pageSize + i + 1}
                          </TableCell>
                          <TableCell>
                            <button
                              type="button"
                              onClick={() => onSelectInvoice(inv.id)}
                              className="font-mono text-xs font-semibold text-fk-blue hover:underline"
                            >
                              {inv.invoiceNumber || '—'}
                            </button>
                          </TableCell>
                          <TableCell>
                            <div className="text-fk-ink">{studentDisplay}</div>
                            {classDisplay !== '—' ? (
                              <div className="text-[11px] text-fk-muted">{classDisplay}</div>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="text-fk-ink">
                              {formatBillingPeriod(inv.billingYear, inv.billingMonth)}
                            </div>
                            <div className="text-[11px] text-fk-muted">
                              {formatFinanceLabel(inv.invoiceType, INVOICE_TYPE_LABELS)}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums text-fk-ink">
                            {formatINR(netPayable)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-fk-green">
                            {formatINR(paid)}
                          </TableCell>
                          <TableCell
                            className={`text-right font-semibold tabular-nums ${
                              outstanding > 0 ? 'text-fk-danger' : 'text-fk-ink'
                            }`}
                          >
                            {formatINR(outstanding)}
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="text-fk-muted">{formatDateShort(inv.dueDate)}</div>
                            {overdue ? (
                              <div className="text-[11px] font-medium text-fk-danger">Overdue</div>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <Badge variant={INVOICE_STATUS_VARIANTS[inv.status] || 'default'}>
                              {formatFinanceLabel(inv.status, INVOICE_STATUS_LABELS)}
                            </Badge>
                          </TableCell>
                          <TableCell className="pr-5 text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => onSelectInvoice(inv.id)}
                              >
                                Details
                              </Button>
                              {outstanding > 0 ? (
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    onPayInvoice({
                                      studentId: inv.studentId,
                                      studentName: studentDisplay === '—' ? undefined : studentDisplay,
                                      initialInvoiceId: inv.id,
                                      outstandingPaise: outstanding,
                                    })
                                  }
                                >
                                  Collect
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
            page={invoices.page}
            totalPages={invoices.totalPages}
            total={invoices.total}
            pageSize={invoices.pageSize}
            onPageChange={invoices.setPage}
            loading={Boolean(invoices.isFetching ?? invoices.loading)}
            refreshing={Boolean(invoices.isRefreshing)}
          />
        </div>
      </Card>
    </div>
  );
}
