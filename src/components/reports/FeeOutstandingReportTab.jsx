'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiList } from '@/lib/auth/use-api-list';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import {
  buildCsvHref,
  buildReportListUrl,
  countActiveFilters,
  formatEnumLabel,
  getBadgeVariant,
  INVOICE_STATUS_VARIANTS,
  INVOICE_STATUSES,
  lookupStudentDisplay,
  MONTHS,
} from './reports-helpers';

const ENDPOINT = '/api/v1/reports/fees/outstanding';
const PAGE_SIZE = 25;
const DEFAULT_FILTERS = {
  format: 'json',
  studentId: '',
  status: '',
  billingYear: '',
  billingMonth: '',
};

/**
 * Fee outstanding report tab displaying server-computed `summary.totalOutstandingPaise`,
 * single-badge overdue invoice rows, and CSV export.
 */
export function FeeOutstandingReportTab() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalOutstandingPaise, setTotalOutstandingPaise] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [tick, setTick] = useState(0);

  const students = useApiList('/api/v1/students?pageSize=100');
  const studentMap = useMemo(() => new Map(students.data.map((s) => [s.id, s])), [students.data]);

  const requestUrl = useMemo(
    () => buildReportListUrl(ENDPOINT, { page, pageSize: PAGE_SIZE }, filters),
    [page, filters]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg('');

    apiFetch(requestUrl)
      .then((res) => {
        if (cancelled) return;
        setRows(Array.isArray(res.data) ? res.data : []);
        setTotal(res.pagination?.total ?? 0);
        setTotalOutstandingPaise(
          typeof res.summary?.totalOutstandingPaise === 'number'
            ? res.summary.totalOutstandingPaise
            : 0
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err?.message || 'Unable to load outstanding fees report.');
        setRows([]);
        setTotal(0);
        setTotalOutstandingPaise(0);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [requestUrl, tick]);

  const updateFilter = useCallback((key, value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  }, []);

  const clearFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
    setPage(1);
  }, []);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  const todayIso = todayIsoDate();
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeFilterCount = countActiveFilters(filters, DEFAULT_FILTERS);
  const csvHref = buildCsvHref(ENDPOINT, filters);

  const enrichedRows = rows.map((inv) => {
    const netPayable =
      typeof inv.netPayablePaise === 'number' ? inv.netPayablePaise : inv.totalAmountPaise;
    const paid = typeof inv.paidPaise === 'number' ? inv.paidPaise : 0;
    const outstanding =
      typeof inv.outstandingPaise === 'number'
        ? inv.outstandingPaise
        : inv.status === 'PAID'
          ? 0
          : Math.max(0, netPayable - paid);
    const overdue =
      typeof inv.isOverdue === 'boolean'
        ? inv.isOverdue
        : outstanding > 0 && Boolean(inv.dueDate) && inv.dueDate < todayIso;
    return { inv, netPayable, paid, outstanding, overdue };
  });

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="text-lg text-navy">Fee Outstanding Report</CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            {loading
              ? 'Loading outstanding invoices…'
              : `${total} ${total === 1 ? 'invoice' : 'invoices'} · Total outstanding: ${formatINR(totalOutstandingPaise)}`}
          </CardDescription>
        </div>
        <a
          href={csvHref}
          className={buttonVariants({
            variant: 'outline',
            size: 'sm',
            className: 'w-full shrink-0 max-sm:min-h-[44px] sm:w-auto',
          })}
        >
          Download CSV
        </a>
      </CardHeader>

      <ListControls
        activeFilterCount={activeFilterCount}
        onClearFilters={clearFilters}
        showPagination={false}
        filters={
          <>
            <Select
              value={filters.studentId}
              onChange={(e) => updateFilter('studentId', e.target.value)}
              className="w-full sm:h-9 sm:w-48"
              aria-label="Filter outstanding fees by student"
            >
              <option value="">All students</option>
              {students.data.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.fullName} ({st.admissionNumber})
                </option>
              ))}
            </Select>
            <Select
              value={filters.status}
              onChange={(e) => updateFilter('status', e.target.value)}
              className="w-full sm:h-9 sm:w-44"
              aria-label="Filter outstanding fees by status"
            >
              <option value="">Open balances (default)</option>
              {INVOICE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {formatEnumLabel(status)}
                </option>
              ))}
            </Select>
            <Select
              value={filters.billingMonth}
              onChange={(e) => updateFilter('billingMonth', e.target.value)}
              className="w-full sm:h-9 sm:w-32"
              aria-label="Filter outstanding fees by billing month"
            >
              <option value="">All months</option>
              {MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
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
              aria-label="Filter outstanding fees by billing year"
              className="w-full sm:h-9 sm:w-24"
            />
          </>
        }
      />

      <CardContent className="p-0">
        {loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={5} />
          </div>
        ) : errorMsg ? (
          <div className="p-4">
            <ErrorBanner
              title="Could not load outstanding fees report"
              message={errorMsg}
              onRetry={reload}
            />
          </div>
        ) : enrichedRows.length === 0 ? (
          <div className="p-4">
            <EmptyState
              variant="plain"
              title="No matching invoices"
              description="Adjust the filters above or download an empty header-only CSV."
            />
          </div>
        ) : (
          <Table variant="plain">
            <TableHeader>
              <TableRow>
                <TableHead className="sticky left-0 z-10 w-14 border-r border-fk-border/60 bg-fk-canvas pl-4 pr-2 sm:pl-5">
                  Sl No
                </TableHead>
                <TableHead>Invoice #</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Period / Type</TableHead>
                <TableHead className="text-right">Net Payable</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="text-right">Outstanding</TableHead>
                <TableHead>Due Date</TableHead>
                <TableHead className="pr-4 sm:pr-5">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {enrichedRows.map(({ inv, netPayable, paid, outstanding, overdue }, i) => {
                const student = lookupStudentDisplay(studentMap, inv.studentId, students.loading);
                const showOverdueBadge = overdue && outstanding > 0;
                return (
                  <TableRow key={inv.id} className="group">
                    <TableCell className="sticky left-0 z-10 w-14 border-r border-fk-border/60 bg-fk-surface pl-4 pr-2 whitespace-nowrap text-fk-muted tabular-nums transition group-hover:bg-fk-tint sm:pl-5">
                      {(page - 1) * PAGE_SIZE + i + 1}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-fk-ink">
                      {inv.invoiceNumber}
                    </TableCell>
                    <TableCell className="text-fk-ink">
                      {student.canLink ? (
                        <Link
                          href={`/admin/students/${inv.studentId}`}
                          title={student.label}
                          className="inline-block max-w-[13rem] truncate align-middle hover:text-fk-blue hover:underline"
                        >
                          {student.label}
                        </Link>
                      ) : (
                        student.label
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-fk-muted">
                      {String(inv.billingMonth).padStart(2, '0')}/{inv.billingYear} ·{' '}
                      {formatEnumLabel(inv.invoiceType)}
                    </TableCell>
                    <TableCell className="text-right text-fk-ink tabular-nums">
                      {formatINR(netPayable)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <span className="text-fk-green">{formatINR(paid)}</span>
                    </TableCell>
                    <TableCell className="text-right font-semibold text-fk-ink tabular-nums">
                      {formatINR(outstanding)}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-fk-muted">
                      {inv.dueDate || '—'}
                    </TableCell>
                    <TableCell className="pr-4 sm:pr-5">
                      {showOverdueBadge ? (
                        <div>
                          <Badge variant="danger">Overdue</Badge>
                          {inv.status && inv.status !== 'OVERDUE' ? (
                            <span className="mt-0.5 block text-[11px] leading-tight text-fk-muted">
                              {formatEnumLabel(inv.status)}
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <Badge variant={getBadgeVariant(INVOICE_STATUS_VARIANTS, inv.status)}>
                          {formatEnumLabel(inv.status)}
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <div className="border-t border-fk-border px-4 py-3 sm:px-5">
        <ListPagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          loading={loading}
        />
      </div>
    </Card>
  );
}
