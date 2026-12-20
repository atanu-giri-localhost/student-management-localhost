'use client';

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
  EXAM_TYPES,
  formatEnumLabel,
  lookupSessionLabel,
} from './reports-helpers';

const ENDPOINT = '/api/v1/reports/examinations';
const DEFAULT_FILTERS = {
  format: 'json',
  academicSessionId: '',
  examType: '',
  isPublished: '',
};

/**
 * Examinations report tab with session/type/publish-state filters and CSV export.
 */
export function ExaminationsReportTab() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const sessions = useApiList('/api/v1/academic-sessions?pageSize=100');

  const list = usePaginatedList(ENDPOINT, {
    pageSize: 25,
    filters,
  });

  const sessionMap = useMemo(() => new Map(sessions.data.map((s) => [s.id, s])), [sessions.data]);

  const activeFilterCount = countActiveFilters(filters, DEFAULT_FILTERS);
  const csvHref = buildCsvHref(ENDPOINT, filters);

  const publishedCount = list.data.filter((ex) => ex.isPublished).length;
  const unpublishedCount = list.data.length - publishedCount;

  const statItems = [
    { label: 'Total Exams', value: list.loading ? '—' : list.total, color: 'ink' },
    { label: 'Published (Page)', value: list.loading ? '—' : publishedCount, color: 'green' },
    {
      label: 'Unpublished (Page)',
      value: list.loading ? '—' : unpublishedCount,
      color: unpublishedCount > 0 ? 'gold' : 'ink',
    },
  ];

  return (
    <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
      <StatStrip items={statItems} />

      <Card>
        <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
          <div className="min-w-0">
            <CardTitle>Examinations Report</CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Scheduled and published examinations by session and type.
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
          activeFilterCount={activeFilterCount}
          onClearFilters={() => setFilters(DEFAULT_FILTERS)}
          showPagination={false}
          filters={
            <>
              <Select
                value={filters.academicSessionId}
                onChange={(e) => setFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                className="h-9 w-full sm:w-44"
                aria-label="Filter exams by session"
              >
                <option value="">All sessions</option>
                {sessions.data.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}{s.isActive ? ' (Active)' : ''}
                  </option>
                ))}
              </Select>
              <Select
                value={filters.examType}
                onChange={(e) => setFilters((f) => ({ ...f, examType: e.target.value }))}
                className="h-9 w-full sm:w-40"
                aria-label="Filter exams by type"
              >
                <option value="">All types</option>
                {EXAM_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {formatEnumLabel(type)}
                  </option>
                ))}
              </Select>
              <Select
                value={filters.isPublished}
                onChange={(e) => setFilters((f) => ({ ...f, isPublished: e.target.value }))}
                className="h-9 w-full sm:w-36"
                aria-label="Filter exams by publish status"
              >
                <option value="">All states</option>
                <option value="true">Published</option>
                <option value="false">Draft</option>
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
                title="Could not load examinations report"
                message={list.errorMsg}
                onRetry={list.reload}
              />
            </div>
          ) : list.data.length === 0 ? (
            <div className="p-4">
              <EmptyState
                variant="plain"
                title="No matching examinations"
                description="Adjust the filters above or download an empty header-only CSV."
              />
            </div>
          ) : (
            <Table variant="plain">
              <TableHeader>
                <TableRow>
                  <TableHead>Sl No</TableHead>
                  <TableHead className="sticky left-0 z-10 bg-fk-surface">Exam Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Session</TableHead>
                  <TableHead>Start Date</TableHead>
                  <TableHead>End Date</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.map((ex, i) => (
                  <TableRow key={ex.id}>
                    <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                      {(list.page - 1) * list.pageSize + i + 1}
                    </TableCell>
                    <TableCell className="sticky left-0 z-10 bg-fk-surface font-medium text-fk-ink">
                      {ex.name}
                    </TableCell>
                    <TableCell>{formatEnumLabel(ex.examType)}</TableCell>
                    <TableCell>
                      {lookupSessionLabel(sessionMap, ex.academicSessionId, sessions.loading)}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-fk-muted">{ex.startDate}</TableCell>
                    <TableCell className="font-mono text-xs text-fk-muted">{ex.endDate}</TableCell>
                    <TableCell>
                      <Badge variant={ex.isPublished ? 'success' : 'warning'}>
                        {ex.isPublished ? 'Published' : 'Draft'}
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
