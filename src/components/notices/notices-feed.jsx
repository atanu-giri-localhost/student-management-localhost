'use client';

import { useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { formatDisplayDate } from '@/lib/dates/format';

export const NOTICE_CATEGORY_OPTIONS = [
  { value: 'GENERAL', label: 'General', badgeVariant: 'default' },
  { value: 'EXAM', label: 'Exam', badgeVariant: 'info' },
  { value: 'HOLIDAY', label: 'Holiday', badgeVariant: 'success' },
  { value: 'EVENT', label: 'Event', badgeVariant: 'primary' },
  { value: 'URGENT', label: 'Urgent', badgeVariant: 'danger' },
  { value: 'FEE', label: 'Fee', badgeVariant: 'warning' },
];

export const NOTICE_CATEGORY_META = Object.fromEntries(
  NOTICE_CATEGORY_OPTIONS.map((item) => [item.value, item])
);

const ISO_CALENDAR_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const NOTICE_DATE_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

export function getNoticeCategoryMeta(category) {
  return (
    NOTICE_CATEGORY_META[category] || {
      value: category || 'GENERAL',
      label: category || 'General',
      badgeVariant: 'default',
    }
  );
}

export function formatNoticeDate(value) {
  if (!value) return '—';
  const trimmed = String(value).trim();
  if (ISO_CALENDAR_DATE_PATTERN.test(trimmed)) {
    return formatDisplayDate(trimmed);
  }
  const parsed = new Date(trimmed);
  if (!Number.isFinite(parsed.getTime())) return '—';
  return NOTICE_DATE_FORMATTER.format(parsed);
}

export function PinGlyph({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

/**
 * Reusable read-only notice board for Teacher, Parent, and Student portals.
 * Server RBAC filters audience, published status, expiry, and student fee exclusion.
 *
 * @param {{
 *   hideFeeCategory?: boolean,
 *   title?: string,
 *   description?: string,
 * }} props
 */
export function NoticesFeed({
  hideFeeCategory = false,
  title = 'Notice Board',
  description = 'Latest announcements, exam updates, holidays, and events.',
}) {
  const [categoryFilter, setCategoryFilter] = useState('');
  const [selectedNotice, setSelectedNotice] = useState(null);

  const categoryOptions = hideFeeCategory
    ? NOTICE_CATEGORY_OPTIONS.filter((item) => item.value !== 'FEE')
    : NOTICE_CATEGORY_OPTIONS;

  const list = usePaginatedList('/api/v1/notices', {
    search: true,
    pageSize: 20,
    filters: { category: categoryFilter },
  });

  const notices = list.data;
  const activeFilterCount = (categoryFilter ? 1 : 0) + (list.searchInput.trim() ? 1 : 0);

  function handleClearFilters() {
    setCategoryFilter('');
    list.setSearchInput('');
  }

  return (
    <div className="min-w-0 space-y-3.5 sm:space-y-6 lg:space-y-6">
      <Card className="min-w-0">
        <CardHeader className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:px-5 lg:py-4">
          <div className="min-w-0">
            <CardTitle>{title}</CardTitle>
            <CardDescription className="text-xs sm:text-sm">{description}</CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={list.reload}
            disabled={list.loading}
            className="shrink-0 self-start sm:self-auto"
          >
            Refresh
          </Button>
        </CardHeader>

        <ListControls
          filters={
            <Select
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              className="h-9 w-full sm:w-44"
              aria-label="Filter notices by category"
            >
              <option value="">All Categories</option>
              {categoryOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          }
          searchInput={list.searchInput}
          onSearchChange={list.setSearchInput}
          searchPlaceholder="Search notices…"
          activeFilterCount={activeFilterCount}
          onClearFilters={handleClearFilters}
          page={list.page}
          totalPages={list.totalPages}
          total={list.total}
          pageSize={list.pageSize}
          onPageChange={list.setPage}
          loading={list.loading}
          showPagination={false}
        />

        <CardContent className="p-3.5 sm:p-5">
          {list.loading ? (
            <LoadingSkeleton rows={4} />
          ) : list.errorMsg ? (
            <ErrorBanner
              title="Could not load notices"
              message={list.errorMsg}
              onRetry={list.reload}
            />
          ) : notices.length === 0 ? (
            <EmptyState
              variant="plain"
              title="No notices found"
              description={
                activeFilterCount > 0
                  ? 'Try clearing your search or category filter.'
                  : 'New announcements from the administration will appear here.'
              }
            />
          ) : (
            <ul className="space-y-3">
              {notices.map((notice) => {
                const categoryMeta = getNoticeCategoryMeta(notice.category);
                const publishedLabel = formatNoticeDate(notice.publishedAt || notice.createdAt);

                return (
                  <li key={notice.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedNotice(notice)}
                      className={
                        notice.isPinned
                          ? 'block w-full rounded-xl border border-fk-gold/60 bg-fk-gold/5 p-3.5 text-left ring-1 ring-fk-gold/25 transition-colors hover:border-fk-gold hover:bg-fk-gold/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 sm:p-4'
                          : 'block w-full rounded-xl border border-fk-border bg-fk-surface p-3.5 text-left transition-colors hover:border-navy/30 hover:bg-cream-2/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 sm:p-4'
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {notice.isPinned ? (
                            <Badge variant="warning" className="gap-1">
                              <PinGlyph className="h-3 w-3" />
                              <span>Pinned</span>
                            </Badge>
                          ) : null}
                          <Badge variant={categoryMeta.badgeVariant}>{categoryMeta.label}</Badge>
                        </div>
                        <span className="text-xs text-fk-muted">{publishedLabel}</span>
                      </div>

                      <h3 className="mt-2 break-words text-sm font-semibold text-fk-ink sm:text-base">
                        {notice.title}
                      </h3>
                      <p className="mt-1 line-clamp-2 break-words text-xs text-fk-muted sm:text-sm">
                        {notice.body}
                      </p>

                      {notice.expiresAt ? (
                        <p className="mt-2 text-[11px] text-fk-muted">
                          Valid until {formatDisplayDate(notice.expiresAt)}
                        </p>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>

        <div className="border-t border-fk-border px-4 py-3 lg:px-5">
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

      {selectedNotice ? (
        <Dialog
          open
          onClose={() => setSelectedNotice(null)}
          title={selectedNotice.title}
          titleClassName="text-base break-words"
          description={`Published ${formatNoticeDate(selectedNotice.publishedAt || selectedNotice.createdAt)}`}
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {selectedNotice.isPinned ? (
                <Badge variant="warning" className="gap-1">
                  <PinGlyph className="h-3 w-3" />
                  <span>Pinned</span>
                </Badge>
              ) : null}
              <Badge variant={getNoticeCategoryMeta(selectedNotice.category).badgeVariant}>
                {getNoticeCategoryMeta(selectedNotice.category).label}
              </Badge>
              {selectedNotice.expiresAt ? (
                <span className="text-xs text-fk-muted">
                  Valid until {formatDisplayDate(selectedNotice.expiresAt)}
                </span>
              ) : null}
            </div>

            <div className="rounded-xl border border-fk-border bg-fk-canvas/50 p-4">
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-fk-ink">
                {selectedNotice.body}
              </p>
            </div>

            <div className="flex justify-end border-t border-fk-border pt-4">
              <Button type="button" variant="outline" onClick={() => setSelectedNotice(null)}>
                Close
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
