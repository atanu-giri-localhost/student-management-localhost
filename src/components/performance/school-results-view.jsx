'use client';

import { useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDisplayDate } from '@/lib/dates/format';

export const SCHOOL_RESULT_TERM_OPTIONS = Object.freeze([
  { value: 'UNIT_TEST', label: 'Unit Test', badgeVariant: 'info' },
  { value: 'HALF_YEARLY', label: 'Half Yearly', badgeVariant: 'primary' },
  { value: 'FINAL', label: 'Final', badgeVariant: 'success' },
  { value: 'PRE_BOARD', label: 'Pre-Board', badgeVariant: 'warning' },
  { value: 'BOARD', label: 'Board', badgeVariant: 'danger' },
  { value: 'OTHER', label: 'Other', badgeVariant: 'default' },
]);

const TERM_META_MAP = Object.fromEntries(
  SCHOOL_RESULT_TERM_OPTIONS.map((option) => [option.value, option])
);

/**
 * Resolve display metadata (label and badge variant) for a school result term type.
 *
 * @param {string | null | undefined} termType
 * @returns {{ value: string, label: string, badgeVariant: string }}
 */
export function getSchoolResultTermMeta(termType) {
  return (
    TERM_META_MAP[termType] || {
      value: termType || 'OTHER',
      label: termType || 'Other',
      badgeVariant: 'default',
    }
  );
}

/**
 * Format a class name and optional section into a single readable label.
 *
 * @param {{ className?: string | null, classSection?: string | null }} item
 * @returns {string}
 */
export function formatSchoolClassLabel(item) {
  if (!item?.className) {
    return '—';
  }
  return item.classSection ? `${item.className} - ${item.classSection}` : item.className;
}

/**
 * Format numeric marks without redundant trailing zeroes.
 *
 * @param {number | null | undefined} value
 * @returns {string}
 */
export function formatMarkValue(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '—';
  }
  const rounded = Math.round(Number(value) * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Format a percentage value with up to 2 decimal places.
 *
 * @param {number | null | undefined} value
 * @returns {string}
 */
export function formatPercentage(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '—';
  }
  return `${formatMarkValue(value)}%`;
}

/**
 * Detail modal displaying school result metadata, aggregate summary,
 * subject-by-subject marks table, remarks, and optional action footer.
 *
 * @param {{
 *   item: Record<string, any> | null,
 *   onClose?: () => void,
 *   showStudent?: boolean,
 *   footerActions?: import('react').ReactNode,
 *   topBanner?: import('react').ReactNode,
 *   extraBody?: import('react').ReactNode,
 * }} props
 */
export function SchoolResultDetailDialog({
  item,
  onClose,
  showStudent = true,
  footerActions,
  topBanner,
  extraBody,
}) {
  if (!item) {
    return null;
  }

  const termMeta = getSchoolResultTermMeta(item.termType);
  const subjects = Array.isArray(item.subjects) ? item.subjects : [];
  const summaryItems = [
    {
      label: 'Total',
      value: `${formatMarkValue(item.totalObtained)} / ${formatMarkValue(item.totalMax)}`,
      color: 'ink',
    },
    {
      label: 'Percentage',
      value: formatPercentage(item.percentage),
      color: 'blue',
    },
    {
      label: 'Grade',
      value: item.gradeLabel || '—',
      color: item.gradeLabel ? 'green' : 'ink',
    },
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      className="max-w-2xl"
      title={item.examName || 'School Result'}
      titleClassName="text-base"
      description={item.schoolName || 'External school examination marks'}
    >
      <div className="space-y-4">
        {topBanner}

        <section className="space-y-3 rounded-xl border border-fk-border bg-fk-canvas/50 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-fk-ink">{item.sessionName || 'Academic Session'}</span>
            <Badge variant={termMeta.badgeVariant}>{termMeta.label}</Badge>
          </div>

          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {showStudent ? (
              <div className="min-w-0">
                <dt className="font-medium uppercase tracking-wide text-fk-muted">Student</dt>
                <dd className="mt-0.5 break-words font-semibold text-fk-ink">
                  {item.studentName || '—'}
                  {item.admissionNumber ? (
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-fk-muted">
                      ({item.admissionNumber})
                    </span>
                  ) : null}
                </dd>
              </div>
            ) : null}
            <div className="min-w-0">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">Class</dt>
              <dd className="mt-0.5 break-words text-fk-ink">{formatSchoolClassLabel(item)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">School Name</dt>
              <dd className="mt-0.5 break-words text-fk-ink">{item.schoolName || '—'}</dd>
            </div>
            <div className="min-w-0">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">Exam Date</dt>
              <dd className="mt-0.5 text-fk-ink">{formatDisplayDate(item.examDate)}</dd>
            </div>
          </dl>
        </section>

        <StatStrip variant="plain" items={summaryItems} />

        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-fk-muted">
            Subject Breakdown ({subjects.length})
          </h3>
          {subjects.length === 0 ? (
            <EmptyState
              variant="plain"
              title="No subjects recorded"
              description="Subject-wise marks have not been added for this result."
            />
          ) : (
            <Table variant="default">
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead className="text-right tabular-nums">Marks</TableHead>
                  <TableHead className="text-right tabular-nums">Max</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {subjects.map((subject, idx) => (
                  <TableRow key={subject.id || `${subject.subjectName}-${idx}`}>
                    <TableCell className="min-w-[140px] whitespace-normal">
                      <p className="font-medium text-fk-ink">{subject.subjectName || '—'}</p>
                      {subject.remarks ? (
                        <p className="mt-0.5 break-words text-[11px] text-fk-muted">
                          {subject.remarks}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {subject.isAbsent ? '—' : formatMarkValue(subject.marksObtained)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-fk-muted">
                      {formatMarkValue(subject.maxMarks)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={subject.isAbsent ? 'warning' : 'success'}>
                        {subject.isAbsent ? 'Absent' : 'Present'}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>

        {item.remarks ? (
          <section className="rounded-xl border border-fk-border bg-fk-surface p-3.5 text-xs">
            <h3 className="font-semibold uppercase tracking-wide text-fk-muted">Remarks</h3>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-fk-ink">
              {item.remarks}
            </p>
          </section>
        ) : null}

        {extraBody}

        <div className="flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">{footerActions}</div>
          {onClose ? (
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Responsive shared read-only list for school results.
 * Renders a plain data table on desktop (`lg+`) and stacked cards on mobile/tablet.
 *
 * @param {{
 *   items?: Array<Record<string, any>>,
 *   loading?: boolean,
 *   error?: string,
 *   onRetry?: () => void,
 *   emptyTitle?: string,
 *   emptyDescription?: string,
 *   showStudentColumn?: boolean,
 *   onRowAction?: (item: Record<string, any>) => void,
 *   rowActionLabel?: string,
 * }} props
 */
export function SchoolResultsView({
  items = [],
  loading = false,
  error = '',
  onRetry,
  emptyTitle = 'No school results found',
  emptyDescription = 'School examination marks recorded by the administration will appear here.',
  showStudentColumn = true,
  onRowAction,
  rowActionLabel = 'View Marks',
}) {
  const [activeItem, setActiveItem] = useState(null);

  function handleAction(item) {
    if (typeof onRowAction === 'function') {
      onRowAction(item);
      return;
    }
    setActiveItem(item);
  }

  if (loading) {
    return (
      <div className="p-4">
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4">
        <ErrorBanner title="Could not load school results" message={error} onRetry={onRetry} />
      </div>
    );
  }

  if (!Array.isArray(items) || items.length === 0) {
    return (
      <div className="p-4">
        <EmptyState variant="plain" title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }

  return (
    <>
      <div className="hidden lg:block">
        <Table variant="plain">
          <TableHeader>
            <TableRow>
              {showStudentColumn ? <TableHead>Student</TableHead> : null}
              <TableHead>School &amp; Exam</TableHead>
              <TableHead>Term</TableHead>
              <TableHead>Class</TableHead>
              <TableHead className="text-right tabular-nums">Marks</TableHead>
              <TableHead className="text-right tabular-nums">Percentage</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const termMeta = getSchoolResultTermMeta(item.termType);
              return (
                <TableRow key={item.id}>
                  {showStudentColumn ? (
                    <TableCell className="min-w-[150px] max-w-[220px] whitespace-normal">
                      <p className="break-words font-semibold text-fk-ink">
                        {item.studentName || '—'}
                      </p>
                      {item.admissionNumber ? (
                        <p className="font-mono text-[11px] text-fk-muted">{item.admissionNumber}</p>
                      ) : null}
                    </TableCell>
                  ) : null}
                  <TableCell className="min-w-[160px] max-w-[260px] whitespace-normal">
                    <p className="break-words font-semibold text-fk-ink">{item.examName || '—'}</p>
                    <p className="break-words text-[11px] text-fk-muted">
                      {item.schoolName || item.sessionName || '—'}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Badge variant={termMeta.badgeVariant}>{termMeta.label}</Badge>
                  </TableCell>
                  <TableCell>{formatSchoolClassLabel(item)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {formatMarkValue(item.totalObtained)} / {formatMarkValue(item.totalMax)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <span className="inline-flex items-center justify-end gap-1.5">
                      <span className="font-semibold text-fk-ink">
                        {formatPercentage(item.percentage)}
                      </span>
                      {item.gradeLabel ? <Badge variant="default">{item.gradeLabel}</Badge> : null}
                    </span>
                  </TableCell>
                  <TableCell className="text-fk-muted">
                    {formatDisplayDate(item.examDate)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleAction(item)}
                    >
                      {onRowAction ? rowActionLabel : 'View'}
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <ul className="divide-y divide-fk-border lg:hidden">
        {items.map((item) => {
          const termMeta = getSchoolResultTermMeta(item.termType);
          return (
            <li key={item.id} className="space-y-3 px-4 py-3.5">
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-fk-ink">
                    {item.examName || '—'}
                  </p>
                  {item.schoolName ? (
                    <p className="mt-0.5 break-words text-xs text-fk-muted">{item.schoolName}</p>
                  ) : null}
                </div>
                <Badge variant={termMeta.badgeVariant} className="shrink-0">
                  {termMeta.label}
                </Badge>
              </div>

              {showStudentColumn ? (
                <p className="text-xs font-medium text-fk-ink">
                  {item.studentName || '—'}
                  {item.admissionNumber ? (
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-fk-muted">
                      {item.admissionNumber}
                    </span>
                  ) : null}
                </p>
              ) : null}

              <p className="text-xs text-fk-muted">
                {formatSchoolClassLabel(item)}
                {item.sessionName ? ` · ${item.sessionName}` : ''}
                {item.examDate ? ` · ${formatDisplayDate(item.examDate)}` : ''}
              </p>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-fk-border bg-fk-canvas/60 px-2.5 py-2">
                  <p className="text-[11px] text-fk-muted">Marks</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-fk-ink">
                    {formatMarkValue(item.totalObtained)} / {formatMarkValue(item.totalMax)}
                  </p>
                </div>
                <div className="rounded-lg border border-fk-border bg-fk-canvas/60 px-2.5 py-2">
                  <p className="text-[11px] text-fk-muted">Percentage</p>
                  <p className="mt-0.5 text-xs font-semibold tabular-nums text-fk-ink">
                    {formatPercentage(item.percentage)}
                  </p>
                </div>
                <div className="rounded-lg border border-fk-border bg-fk-canvas/60 px-2.5 py-2">
                  <p className="text-[11px] text-fk-muted">Grade</p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-fk-ink">
                    {item.gradeLabel || '—'}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleAction(item)}
                className="min-h-[40px] w-full"
              >
                {rowActionLabel}
              </Button>
            </li>
          );
        })}
      </ul>

      {!onRowAction && activeItem ? (
        <SchoolResultDetailDialog
          item={activeItem}
          showStudent={showStudentColumn}
          onClose={() => setActiveItem(null)}
        />
      ) : null}
    </>
  );
}

export default SchoolResultsView;
