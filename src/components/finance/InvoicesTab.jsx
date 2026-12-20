'use client';

import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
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
 * Renders a loaded-page/total summary StatStrip above the main invoice ledger card.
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
 *   onOpenGenerate: () => void,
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
  onOpenGenerate,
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

  const summary = useMemo(() => {
    let paidCount = 0;
    let openCount = 0;
    let loadedOutstandingPaise = 0;

    for (const inv of rows) {
      const { outstanding } = computeInvoiceAmounts(inv);
      if (inv.status === 'PAID') {
        paidCount += 1;
      } else {
        openCount += 1;
      }
      loadedOutstandingPaise += outstanding;
    }

    return { paidCount, openCount, loadedOutstandingPaise };
  }, [rows]);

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

  const statItems = [
    {
      label: 'Total Bills',
      value: isInitialLoading ? '—' : invoices.total,
      color: 'ink',
    },
    {
      label: 'Paid (Page)',
      value: isInitialLoading ? '—' : summary.paidCount,
      color: 'green',
    },
    {
      label: 'Unpaid / Partial (Page)',
      value: isInitialLoading ? '—' : summary.openCount,
      color: 'orange',
    },
    hasAllFilteredOutstanding
      ? {
          label: 'Outstanding (All Filtered)',
          value: isInitialLoading ? '—' : formatINR(resolvedTotalOutstandingPaise),
          color: resolvedTotalOutstandingPaise > 0 ? 'danger' : 'green',
        }
      : {
          label: 'Balance Left (Page)',
          value: isInitialLoading ? '—' : formatINR(summary.loadedOutstandingPaise),
          color: summary.loadedOutstandingPaise > 0 ? 'danger' : 'green',
        },
  ];

  return (
    <div className="space-y-3.5 sm:space-y-6">
      <StatStrip items={statItems} />

      <Card>
        <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
          <div className="min-w-0">
            <CardTitle>Monthly Bills</CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Click any bill to view fee items, payments, and discounts or fines.
            </CardDescription>
          </div>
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
                className="h-9 w-full sm:w-40"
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
                className="h-9 w-full sm:w-44"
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
                className="h-9 justify-between gap-1.5 whitespace-nowrap sm:justify-center"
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
          loading={invoices.loading}
          showPagination={false}
        />

        {showMoreFilters ? (
          <div
            id="invoices-more-filters"
            className="grid grid-cols-1 gap-2 border-b border-fk-border bg-fk-canvas/60 px-3.5 py-2.5 sm:flex sm:flex-wrap sm:items-center sm:px-5"
          >
            <Select
              value={filters.overdue}
              onChange={(e) => updateFilter('overdue', e.target.value)}
              className="h-9 w-full sm:w-40"
              aria-label="Filter bills by overdue"
            >
              <option value="">All due states</option>
              <option value="true">Overdue only</option>
              <option value="false">Not overdue</option>
            </Select>
            <Select
              value={filters.billingMonth}
              onChange={(e) => updateFilter('billingMonth', e.target.value)}
              className="h-9 w-full sm:w-36"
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
              className="h-9 w-full sm:w-28"
            />
          </div>
        ) : null}

        <CardContent className="p-0">
          {invoices.loading ? (
            <div className="p-4">
              <LoadingSkeleton rows={4} />
            </div>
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
                description="Make monthly bills for a class or individual student to start collecting fees."
                action={
                  <Button variant="cta" size="sm" onClick={onOpenGenerate}>
                    Make Monthly Bills
                  </Button>
                }
              />
            </div>
          ) : (
            <Table variant="plain">
              <TableHeader>
                <TableRow>
                  <TableHead className="sticky left-0 z-10 bg-fk-canvas pl-3.5 sm:pl-5">
                    Bill #
                  </TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead>Month / Type</TableHead>
                  <TableHead className="text-right tabular-nums">Amount Due</TableHead>
                  <TableHead className="text-right tabular-nums">Paid</TableHead>
                  <TableHead className="text-right tabular-nums">Balance Left</TableHead>
                  <TableHead>Due Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-3.5 text-right sm:pr-5">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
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
                    <TableRow key={inv.id} className="group">
                      <TableCell className="sticky left-0 z-10 bg-fk-surface pl-3.5 group-hover:bg-fk-tint sm:pl-5">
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
                      <TableCell className="pr-3.5 text-right sm:pr-5">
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
          )}
        </CardContent>

        <div className="border-t border-fk-border px-3.5 py-3 sm:px-5">
          <ListPagination
            page={invoices.page}
            totalPages={invoices.totalPages}
            total={invoices.total}
            pageSize={invoices.pageSize}
            onPageChange={invoices.setPage}
            loading={invoices.loading}
          />
        </div>
      </Card>
    </div>
  );
}
