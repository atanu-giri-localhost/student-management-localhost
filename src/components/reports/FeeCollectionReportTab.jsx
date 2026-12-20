'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiList } from '@/lib/auth/use-api-list';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import {
  buildCsvHref,
  buildReportListUrl,
  countActiveFilters,
  formatEnumLabel,
  getBadgeVariant,
  lookupStudentDisplay,
  PAYMENT_METHODS,
  PAYMENT_STATUS_VARIANTS,
  PAYMENT_STATUSES,
} from './reports-helpers';

const ENDPOINT = '/api/v1/reports/fees/collection';
const PAGE_SIZE = 25;
const DEFAULT_FILTERS = {
  format: 'json',
  studentId: '',
  status: '',
  paymentMethod: '',
  fromDate: '',
  toDate: '',
};

/**
 * Fee collection report tab displaying server-computed `summary.totalCollectedPaise`
 * alongside paginated payment rows, date range validation, and CSV export.
 */
export function FeeCollectionReportTab() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalCollectedPaise, setTotalCollectedPaise] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [tick, setTick] = useState(0);

  const students = useApiList('/api/v1/students?pageSize=100');
  const studentMap = useMemo(() => new Map(students.data.map((s) => [s.id, s])), [students.data]);

  const isDateRangeInvalid = Boolean(
    filters.fromDate && filters.toDate && filters.toDate < filters.fromDate
  );

  const requestUrl = useMemo(
    () => buildReportListUrl(ENDPOINT, { page, pageSize: PAGE_SIZE }, filters),
    [page, filters]
  );

  useEffect(() => {
    if (isDateRangeInvalid) {
      setLoading(false);
      setErrorMsg('');
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setErrorMsg('');

    apiFetch(requestUrl)
      .then((res) => {
        if (cancelled) return;
        setRows(Array.isArray(res.data) ? res.data : []);
        setTotal(res.pagination?.total ?? 0);
        setTotalCollectedPaise(
          typeof res.summary?.totalCollectedPaise === 'number'
            ? res.summary.totalCollectedPaise
            : 0
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err?.message || 'Unable to load fee collection report.');
        setRows([]);
        setTotal(0);
        setTotalCollectedPaise(0);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [requestUrl, isDateRangeInvalid, tick]);

  const updateFilter = useCallback((key, value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  }, []);

  const clearFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
    setPage(1);
  }, []);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeFilterCount = countActiveFilters(filters, DEFAULT_FILTERS);
  const csvHref = buildCsvHref(ENDPOINT, filters);

  const postedOnPage = rows.filter((p) => p.status === 'POSTED').length;
  const reversedOnPage = rows.filter((p) => p.status === 'REVERSED').length;
  const metricsUnavailable = loading || isDateRangeInvalid;

  const statItems = [
    { label: 'Total Payments', value: metricsUnavailable ? '—' : total, color: 'ink' },
    {
      label: 'Total Collected',
      value: metricsUnavailable ? '—' : formatINR(totalCollectedPaise),
      color: 'green',
    },
    { label: 'Posted (Page)', value: metricsUnavailable ? '—' : postedOnPage, color: 'blue' },
    {
      label: 'Reversed (Page)',
      value: metricsUnavailable ? '—' : reversedOnPage,
      color: reversedOnPage > 0 ? 'danger' : 'ink',
    },
  ];

  return (
    <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
      <StatStrip items={statItems} />

      <Card>
        <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
          <div className="min-w-0">
            <CardTitle>Fee Collection Report</CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Posted and reversed fee payments by method and date range.
            </CardDescription>
          </div>
          {isDateRangeInvalid ? (
            <Button type="button" variant="outline" size="sm" disabled className="shrink-0 self-start sm:self-auto">
              Download CSV
            </Button>
          ) : (
            <a
              href={csvHref}
              className={buttonVariants({
                variant: 'outline',
                size: 'sm',
                className: 'shrink-0 self-start sm:self-auto',
              })}
            >
              Download CSV
            </a>
          )}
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
                className="h-9 w-full sm:w-48"
                aria-label="Filter collections by student"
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
                className="h-9 w-full sm:w-36"
                aria-label="Filter collections by status"
              >
                <option value="">All statuses</option>
                {PAYMENT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {formatEnumLabel(status)}
                  </option>
                ))}
              </Select>
              <Select
                value={filters.paymentMethod}
                onChange={(e) => updateFilter('paymentMethod', e.target.value)}
                className="h-9 w-full sm:w-40"
                aria-label="Filter collections by payment method"
              >
                <option value="">All methods</option>
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {formatEnumLabel(method)}
                  </option>
                ))}
              </Select>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                <Input
                  type="date"
                  value={filters.fromDate}
                  onChange={(e) => updateFilter('fromDate', e.target.value)}
                  placeholder="From date"
                  aria-label="Collection from date"
                  className="h-9 w-full sm:w-36"
                />
                <Input
                  type="date"
                  value={filters.toDate}
                  onChange={(e) => updateFilter('toDate', e.target.value)}
                  placeholder="To date"
                  aria-label="Collection to date"
                  hasError={isDateRangeInvalid}
                  className="h-9 w-full sm:w-36"
                />
              </div>
            </>
          }
        />

        <CardContent className="p-0">
          {isDateRangeInvalid ? (
            <div className="p-4">
              <ErrorBanner
                title="Invalid date range"
                message="To date must be on or after From date."
              />
            </div>
          ) : loading ? (
            <div className="p-4">
              <LoadingSkeleton rows={5} />
            </div>
          ) : errorMsg ? (
            <div className="p-4">
              <ErrorBanner
                title="Could not load fee collection report"
                message={errorMsg}
                onRetry={reload}
              />
            </div>
          ) : rows.length === 0 ? (
            <div className="p-4">
              <EmptyState
                variant="plain"
                title="No matching payments"
                description="Adjust the filters above or download an empty header-only CSV."
              />
            </div>
          ) : (
            <Table variant="plain">
              <TableHeader>
                <TableRow>
                  <TableHead>Sl No</TableHead>
                  <TableHead className="sticky left-0 z-10 bg-fk-surface">Student</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Payment Date</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p, i) => {
                  const student = lookupStudentDisplay(studentMap, p.studentId, students.loading);
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                        {(page - 1) * PAGE_SIZE + i + 1}
                      </TableCell>
                      <TableCell className="sticky left-0 z-10 bg-fk-surface font-medium text-fk-ink">
                        {student.canLink ? (
                          <Link
                            href={`/admin/students/${p.studentId}`}
                            title={student.label}
                            className="inline-block max-w-[13rem] truncate align-middle hover:text-fk-blue hover:underline"
                          >
                            {student.label}
                          </Link>
                        ) : (
                          student.label
                        )}
                      </TableCell>
                      <TableCell className="text-right font-semibold text-fk-ink tabular-nums">
                        {formatINR(p.amountPaidPaise)}
                      </TableCell>
                      <TableCell>{formatEnumLabel(p.paymentMethod)}</TableCell>
                      <TableCell className="font-mono text-xs text-fk-muted">
                        {p.transactionReference || '—'}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-fk-muted">
                        {p.paymentDate || '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant={getBadgeVariant(PAYMENT_STATUS_VARIANTS, p.status)}>
                          {formatEnumLabel(p.status)}
                        </Badge>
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
            page={isDateRangeInvalid ? 1 : page}
            totalPages={isDateRangeInvalid ? 1 : totalPages}
            total={isDateRangeInvalid ? 0 : total}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            loading={loading || isDateRangeInvalid}
          />
        </div>
      </Card>
    </div>
  );
}
