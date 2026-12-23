'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowRightIcon } from '@/components/ui/icons';
import { apiFetch } from '@/lib/http/api-client';
import { cn } from '@/lib/utils';

const CATEGORY_BADGES = {
  GENERAL: { label: 'General', variant: 'default' },
  EXAM: { label: 'Exam', variant: 'info' },
  HOLIDAY: { label: 'Holiday', variant: 'success' },
  EVENT: { label: 'Event', variant: 'primary' },
  URGENT: { label: 'Urgent', variant: 'danger' },
  FEE: { label: 'Fee', variant: 'warning' },
};

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

const ISO_CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function formatShortDate(value) {
  if (!value) return '—';
  const trimmed = String(value).trim();
  const match = ISO_CALENDAR_DATE_PATTERN.exec(trimmed);
  if (match) {
    const utcDate = new Date(
      Date.UTC(
        Number.parseInt(match[1], 10),
        Number.parseInt(match[2], 10) - 1,
        Number.parseInt(match[3], 10)
      )
    );
    return Number.isFinite(utcDate.getTime()) ? SHORT_DATE_FORMATTER.format(utcDate) : '—';
  }
  const parsed = new Date(trimmed);
  if (!Number.isFinite(parsed.getTime())) return '—';
  return SHORT_DATE_FORMATTER.format(parsed);
}

/**
 * Compact dashboard summary card displaying up to 3 latest notices.
 * Gracefully degrades on fetch errors so a notice outage never breaks a dashboard.
 *
 * @param {{
 *   viewAllHref: string,
 *   title?: string,
 *   queryParams?: Record<string, string | number | boolean | undefined | null>,
 *   className?: string,
 * }} props
 */
export function LatestNoticesCard({
  viewAllHref,
  title = 'Latest Notices',
  queryParams,
  className,
}) {
  const queryKey = JSON.stringify(queryParams ?? null);

  const requestUrl = useMemo(() => {
    const params = new URLSearchParams({ page: '1', pageSize: '3' });
    const parsed = queryKey !== 'null' ? JSON.parse(queryKey) : null;
    if (parsed && typeof parsed === 'object') {
      for (const [key, value] of Object.entries(parsed)) {
        if (value !== undefined && value !== null && value !== '') {
          params.set(key, String(value));
        }
      }
    }
    return `/api/v1/notices?${params.toString()}`;
  }, [queryKey]);

  const [state, setState] = useState({ url: '', items: [], failed: false });

  useEffect(() => {
    const controller = new AbortController();

    apiFetch(requestUrl, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const rows = Array.isArray(res?.data) ? res.data.slice(0, 3) : [];
        setState({ url: requestUrl, items: rows, failed: false });
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        setState({ url: requestUrl, items: [], failed: true });
      });

    return () => {
      controller.abort();
    };
  }, [requestUrl]);

  const loading = state.url !== requestUrl;
  const items = loading ? [] : state.items;
  const failed = !loading && state.failed;

  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader className="flex flex-row items-center justify-between gap-3 px-4 py-3 sm:px-5 sm:py-4">
        <CardTitle className="truncate">{title}</CardTitle>
        <Link
          href={viewAllHref}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-fk-blue transition-colors hover:text-fk-blue-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 sm:text-sm"
        >
          <span>View all</span>
          <ArrowRightIcon className="h-3.5 w-3.5" />
        </Link>
      </CardHeader>

      <CardContent className="px-4 pb-4 pt-0 sm:px-5 sm:pb-5">
        {loading ? (
          <div role="status" aria-label="Loading latest notices" className="space-y-2">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-12 animate-pulse rounded-xl border border-fk-border bg-cream-2/60"
              />
            ))}
          </div>
        ) : failed ? (
          <p className="py-3 text-sm text-fk-muted">Notices are temporarily unavailable.</p>
        ) : items.length === 0 ? (
          <p className="py-3 text-sm text-fk-muted">No published notices right now.</p>
        ) : (
          <ul className="space-y-2">
            {items.map((notice) => {
              const badge = CATEGORY_BADGES[notice.category] || {
                label: notice.category || 'General',
                variant: 'default',
              };
              const dateLabel = formatShortDate(notice.publishedAt || notice.createdAt);

              return (
                <li key={notice.id}>
                  <Link
                    href={viewAllHref}
                    className={
                      notice.isPinned
                        ? 'flex items-start justify-between gap-3 rounded-xl border border-fk-gold/60 bg-fk-gold/5 px-3.5 py-2.5 text-sm transition-colors hover:border-fk-gold hover:bg-fk-gold/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60'
                        : 'flex items-start justify-between gap-3 rounded-xl border border-fk-border bg-cream/40 px-3.5 py-2.5 text-sm transition-colors hover:border-navy/30 hover:bg-cream-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60'
                    }
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="truncate font-semibold text-fk-ink">{notice.title}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {notice.isPinned ? <Badge variant="warning">Pinned</Badge> : null}
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </div>
                    </div>
                    <span className="shrink-0 pt-0.5 text-xs text-fk-muted">{dateLabel}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
