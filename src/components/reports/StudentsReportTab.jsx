'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import {
  buildCsvHref,
  countActiveFilters,
  formatEnumLabel,
  getBadgeVariant,
  LIFECYCLE_STATUS_VARIANTS,
  LIFECYCLE_STATUSES,
  lookupClassLabel,
} from './reports-helpers';

const ENDPOINT = '/api/v1/reports/students';
const DEFAULT_FILTERS = {
  format: 'json',
  lifecycleStatus: '',
  academicSessionId: '',
  classId: '',
};

/**
 * Students report tab with session/class/lifecycle filters, search, summary strip, and CSV export.
 */
export function StudentsReportTab() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const sessions = useApiList('/api/v1/academic-sessions?pageSize=100');
  const classes = useApiList('/api/v1/classes?pageSize=100');

  const list = usePaginatedList(ENDPOINT, {
    search: true,
    pageSize: 25,
    filters,
  });

  const classMap = useMemo(() => new Map(classes.data.map((c) => [c.id, c])), [classes.data]);

  const activeFilterCount =
    countActiveFilters(filters, DEFAULT_FILTERS) + (list.searchInput.trim() ? 1 : 0);

  const handleClearFilters = () => {
    setFilters(DEFAULT_FILTERS);
    list.setSearchInput('');
  };

  const csvHref = buildCsvHref(ENDPOINT, {
    ...filters,
    search: list.searchInput,
  });

  const activeCount = list.data.filter((st) => st.lifecycleStatus === 'ACTIVE').length;
  const inactiveOrLeftCount = list.data.filter(
    (st) => st.lifecycleStatus === 'INACTIVE' || st.lifecycleStatus === 'LEFT'
  ).length;

  const statItems = [
    { label: 'Total Students', value: list.loading ? '—' : list.total, color: 'ink' },
    { label: 'Loaded (Page)', value: list.loading ? '—' : list.data.length, color: 'blue' },
    { label: 'Active (Page)', value: list.loading ? '—' : activeCount, color: 'green' },
    {
      label: 'Inactive / Left (Page)',
      value: list.loading ? '—' : inactiveOrLeftCount,
      color: inactiveOrLeftCount > 0 ? 'gold' : 'ink',
    },
  ];

  return (
    <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
      <StatStrip items={statItems} />

      <Card>
        <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
          <div className="min-w-0">
            <CardTitle>Students Report</CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Student roster with lifecycle, session, and class filters.
            </CardDescription>
          </div>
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
        </CardHeader>

        <ListControls
          searchInput={list.searchInput}
          onSearchChange={list.setSearchInput}
          searchPlaceholder="Search name or admission #…"
          activeFilterCount={activeFilterCount}
          onClearFilters={handleClearFilters}
          showPagination={false}
          filters={
            <>
              <Select
                value={filters.lifecycleStatus}
                onChange={(e) => setFilters((f) => ({ ...f, lifecycleStatus: e.target.value }))}
                className="h-9 w-full sm:w-36"
                aria-label="Filter by lifecycle status"
              >
                <option value="">All statuses</option>
                {LIFECYCLE_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {formatEnumLabel(status)}
                  </option>
                ))}
              </Select>
              <Select
                value={filters.academicSessionId}
                onChange={(e) => setFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                className="h-9 w-full sm:w-44"
                aria-label="Filter by academic session"
              >
                <option value="">All sessions</option>
                {sessions.data.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}{s.isActive ? ' (Active)' : ''}
                  </option>
                ))}
              </Select>
              <Select
                value={filters.classId}
                onChange={(e) => setFilters((f) => ({ ...f, classId: e.target.value }))}
                className="h-9 w-full sm:w-40"
                aria-label="Filter by class"
              >
                <option value="">All classes</option>
                {classes.data.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.section ? ` - ${c.section}` : ''}
                  </option>
                ))}
              </Select>
            </>
          }
        />

        <CardContent className="p-0">
          {list.loading ? (
            <div className="p-4">
              <LoadingSkeleton rows={5} />
            </div>
          ) : list.errorMsg ? (
            <div className="p-4">
              <ErrorBanner
                title="Could not load student report"
                message={list.errorMsg}
                onRetry={list.reload}
              />
            </div>
          ) : list.data.length === 0 ? (
            <div className="p-4">
              <EmptyState
                variant="plain"
                title="No matching students"
                description="Adjust the filters above or download an empty header-only CSV."
              />
            </div>
          ) : (
            <Table variant="plain">
              <TableHeader>
                <TableRow>
                  <TableHead>Sl No</TableHead>
                  <TableHead>Adm. No</TableHead>
                  <TableHead className="sticky left-0 z-10 bg-fk-surface">Full Name</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Roll #</TableHead>
                  <TableHead>Contact Phone</TableHead>
                  <TableHead>Admission Date</TableHead>
                  <TableHead>Lifecycle</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.map((st, i) => (
                  <TableRow key={st.id}>
                    <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                      {(list.page - 1) * list.pageSize + i + 1}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-fk-muted">
                      {st.admissionNumber}
                    </TableCell>
                    <TableCell className="sticky left-0 z-10 bg-fk-surface font-medium text-fk-ink">
                      <Link
                        href={`/admin/students/${st.id}`}
                        title={st.fullName}
                        className="inline-block max-w-[11rem] truncate align-middle hover:text-fk-blue hover:underline"
                      >
                        {st.fullName}
                      </Link>
                    </TableCell>
                    <TableCell>{lookupClassLabel(classMap, st.classId, classes.loading)}</TableCell>
                    <TableCell className="font-mono text-xs text-fk-muted tabular-nums">
                      {st.rollNumber || '—'}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-fk-muted">
                      {st.contactPhone || '—'}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-fk-muted">
                      {st.admissionDate || '—'}
                    </TableCell>
                    <TableCell>
                      <Badge variant={getBadgeVariant(LIFECYCLE_STATUS_VARIANTS, st.lifecycleStatus)}>
                        {formatEnumLabel(st.lifecycleStatus)}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>

        <div className="border-t border-fk-border px-3.5 py-3 sm:px-5">
          <ListPagination
            page={list.page}
            totalPages={list.totalPages}
            total={list.total}
            pageSize={list.pageSize}
            onPageChange={list.setPage}
            loading={list.loading}
          />
        </div>
      </Card>
    </div>
  );
}
