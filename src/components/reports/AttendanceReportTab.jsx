'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import {
  buildCsvHref,
  countActiveFilters,
  formatEnumLabel,
  lookupEnrollmentDisplay,
  REGISTER_TYPES,
} from './reports-helpers';

const ENDPOINT = '/api/v1/reports/attendance';
const DEFAULT_FILTERS = {
  format: 'json',
  academicSessionId: '',
  classId: '',
  registerType: 'DAILY',
  fromDate: '',
  toDate: '',
};

/**
 * Attendance summary report tab (daily/period) with date range validation and CSV export.
 */
export function AttendanceReportTab() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const sessions = useApiList('/api/v1/academic-sessions?pageSize=100');
  const classes = useApiList('/api/v1/classes?pageSize=100');

  const isDateRangeInvalid = Boolean(
    filters.fromDate && filters.toDate && filters.toDate < filters.fromDate
  );

  const list = usePaginatedList(isDateRangeInvalid ? null : ENDPOINT, {
    pageSize: 25,
    filters,
  });

  const activeSessionId = sessions.data.find((s) => s.isActive)?.id || '';
  const effectiveSessionId = filters.academicSessionId || activeSessionId;
  const scopedQuery =
    effectiveSessionId || filters.classId
      ? `${effectiveSessionId ? `&academicSessionId=${encodeURIComponent(effectiveSessionId)}` : ''}${
          filters.classId ? `&classId=${encodeURIComponent(filters.classId)}` : ''
        }`
      : '';

  const scopedEnrollments = useApiList(
    scopedQuery ? `/api/v1/enrollments?pageSize=100${scopedQuery}` : null
  );
  const scopedStudents = useApiList(
    scopedQuery ? `/api/v1/students?pageSize=100${scopedQuery}` : null
  );

  const classMap = useMemo(() => new Map(classes.data.map((c) => [c.id, c])), [classes.data]);
  const studentMap = useMemo(
    () => new Map(scopedStudents.data.map((s) => [s.id, s])),
    [scopedStudents.data]
  );
  const enrollmentMap = useMemo(
    () => new Map(scopedEnrollments.data.map((e) => [e.id, e])),
    [scopedEnrollments.data]
  );

  const lookupsLoading =
    scopedEnrollments.loading || scopedStudents.loading || classes.loading || sessions.loading;

  const activeFilterCount = countActiveFilters(filters, DEFAULT_FILTERS);
  const csvHref = buildCsvHref(ENDPOINT, filters);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="text-lg text-navy">Attendance Report</CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            {isDateRangeInvalid
              ? 'Adjust date range to view attendance summaries.'
              : list.loading
                ? 'Loading attendance summary…'
                : `${list.total} ${list.total === 1 ? 'enrollment' : 'enrollments'} · ${formatEnumLabel(filters.registerType)} register.`}
          </CardDescription>
        </div>
        {isDateRangeInvalid ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled
            className="w-full shrink-0 max-sm:min-h-[44px] sm:w-auto"
          >
            Download CSV
          </Button>
        ) : (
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
        )}
      </CardHeader>

      <ListControls
        activeFilterCount={activeFilterCount}
        onClearFilters={() => setFilters(DEFAULT_FILTERS)}
        showPagination={false}
        filters={
          <>
            <Select
              value={filters.academicSessionId}
              onChange={(e) => setFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
              className="w-full sm:h-9 sm:w-44"
              aria-label="Filter attendance by session"
            >
              <option value="">Active session (default)</option>
              {sessions.data.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}{s.isActive ? ' (Active)' : ''}
                </option>
              ))}
            </Select>
            <Select
              value={filters.classId}
              onChange={(e) => setFilters((f) => ({ ...f, classId: e.target.value }))}
              className="w-full sm:h-9 sm:w-40"
              aria-label="Filter attendance by class"
            >
              <option value="">All classes</option>
              {classes.data.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.section ? ` - ${c.section}` : ''}
                </option>
              ))}
            </Select>
            <Select
              value={filters.registerType}
              onChange={(e) => setFilters((f) => ({ ...f, registerType: e.target.value }))}
              className="w-full sm:h-9 sm:w-32"
              aria-label="Filter attendance by register type"
            >
              {REGISTER_TYPES.map((type) => (
                <option key={type} value={type}>
                  {formatEnumLabel(type)}
                </option>
              ))}
            </Select>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <Input
                type="date"
                value={filters.fromDate}
                onChange={(e) => setFilters((f) => ({ ...f, fromDate: e.target.value }))}
                placeholder="From date"
                aria-label="Attendance from date"
                className="w-full sm:h-9 sm:w-36"
              />
              <Input
                type="date"
                value={filters.toDate}
                onChange={(e) => setFilters((f) => ({ ...f, toDate: e.target.value }))}
                placeholder="To date"
                aria-label="Attendance to date"
                hasError={isDateRangeInvalid}
                className="w-full sm:h-9 sm:w-36"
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
        ) : list.loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={5} />
          </div>
        ) : list.errorMsg ? (
          <div className="p-4">
            <ErrorBanner
              title="Could not load attendance report"
              message={list.errorMsg}
              onRetry={list.reload}
            />
          </div>
        ) : list.data.length === 0 ? (
          <div className="p-4">
            <EmptyState
              variant="plain"
              title="No matching attendance records"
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
                <TableHead>Student / Enrollment</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Present</TableHead>
                <TableHead className="text-right">Absent</TableHead>
                <TableHead className="text-right">Late</TableHead>
                <TableHead className="text-right">Leave</TableHead>
                <TableHead className="pr-4 text-right sm:pr-5">Attendance %</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.map((row, i) => {
                const display = lookupEnrollmentDisplay(
                  enrollmentMap,
                  studentMap,
                  classMap,
                  row.enrollmentId,
                  lookupsLoading
                );
                return (
                  <TableRow key={row.enrollmentId} className="group">
                    <TableCell className="sticky left-0 z-10 w-14 border-r border-fk-border/60 bg-fk-surface pl-4 pr-2 whitespace-nowrap text-fk-muted tabular-nums transition group-hover:bg-fk-tint sm:pl-5">
                      {(list.page - 1) * list.pageSize + i + 1}
                    </TableCell>
                    <TableCell className="font-medium text-fk-ink">
                      {display.studentId && display.label !== '—' && display.label !== 'Loading…' ? (
                        <Link
                          href={`/admin/students/${display.studentId}`}
                          title={display.label}
                          className="inline-block max-w-[13rem] truncate align-middle hover:text-fk-blue hover:underline"
                        >
                          {display.label}
                        </Link>
                      ) : (
                        display.label
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{row.totalRecords}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      <span className="text-fk-green">{row.presentCount}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <span className="text-fk-danger">{row.absentCount}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <span className="text-gold-text">{row.lateCount}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{row.leaveCount}</TableCell>
                    <TableCell className="pr-4 text-right font-semibold text-fk-ink tabular-nums sm:pr-5">
                      {row.attendancePercentage}%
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
          page={isDateRangeInvalid ? 1 : list.page}
          totalPages={isDateRangeInvalid ? 1 : list.totalPages}
          total={isDateRangeInvalid ? 0 : list.total}
          pageSize={list.pageSize}
          onPageChange={list.setPage}
          loading={list.loading || isDateRangeInvalid}
        />
      </div>
    </Card>
  );
}
