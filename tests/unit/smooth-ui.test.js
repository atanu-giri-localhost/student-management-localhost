import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: ({ href, children, ...props }) => h('a', { href, ...props }, children),
  };
});

import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListPagination } from '@/components/layout/list-controls';
import { PortalShell } from '@/components/layout/portal-shell';
import { RouteProgressBar } from '@/components/layout/RouteProgressBar';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { resolveListLoadingState } from '@/lib/auth/use-paginated-list';

function countOccurrences(html, needle) {
  return html.split(needle).length - 1;
}

describe('resolveListLoadingState', () => {
  it('returns loading for initial load with no prior items', () => {
    expect(
      resolveListLoadingState({ isFetching: true, hasLoaded: false, itemCount: 0 })
    ).toEqual({ loading: true, isRefreshing: false, isFetching: true });
  });

  it('returns isRefreshing when refetching with existing rows and keepPreviousData enabled', () => {
    expect(
      resolveListLoadingState({
        isFetching: true,
        hasLoaded: true,
        itemCount: 5,
        keepPreviousData: true,
      })
    ).toEqual({ loading: false, isRefreshing: true, isFetching: true });
  });

  it('returns loading when refetching with keepPreviousData disabled', () => {
    expect(
      resolveListLoadingState({
        isFetching: true,
        hasLoaded: true,
        itemCount: 5,
        keepPreviousData: false,
      })
    ).toEqual({ loading: true, isRefreshing: false, isFetching: true });
  });

  it('returns loading when refetching after a previously empty loaded result', () => {
    expect(
      resolveListLoadingState({
        isFetching: true,
        hasLoaded: true,
        itemCount: 0,
        keepPreviousData: true,
      })
    ).toEqual({ loading: true, isRefreshing: false, isFetching: true });
  });

  it('returns idle flags when isFetching is false', () => {
    expect(
      resolveListLoadingState({ isFetching: false, hasLoaded: false, itemCount: 0 })
    ).toEqual({ loading: false, isRefreshing: false, isFetching: false });
    expect(
      resolveListLoadingState({
        isFetching: false,
        hasLoaded: true,
        itemCount: 5,
        keepPreviousData: true,
      })
    ).toEqual({ loading: false, isRefreshing: false, isFetching: false });
  });
});

describe('Smooth UI SSR rendering', () => {
  it('renders LoadingSkeleton card, plain, table (4x6), and kpi variants with status semantics and skeleton bars', () => {
    const cardHtml = renderToStaticMarkup(createElement(LoadingSkeleton));
    expect(cardHtml).toContain('role="status"');
    expect(cardHtml).toContain('aria-busy="true"');
    expect(cardHtml).toContain('sr-only');
    expect(cardHtml).toContain('bg-fk-surface');
    expect(countOccurrences(cardHtml, 'sms-skeleton-bar')).toBe(4);

    const plainHtml = renderToStaticMarkup(createElement(LoadingSkeleton, { variant: 'plain' }));
    expect(plainHtml).toContain('role="status"');
    expect(plainHtml).toContain('aria-busy="true"');
    expect(plainHtml).toContain('sr-only');
    expect(plainHtml).not.toContain('bg-fk-surface');
    expect(plainHtml).not.toContain('border-fk-border');
    expect(countOccurrences(plainHtml, 'sms-skeleton-bar')).toBe(4);

    const tableHtml = renderToStaticMarkup(
      createElement(LoadingSkeleton, { variant: 'table', rows: 4, columns: 6 })
    );
    expect(tableHtml).toContain('role="status"');
    expect(tableHtml).toContain('aria-busy="true"');
    expect(tableHtml).toContain('sr-only');
    expect(countOccurrences(tableHtml, 'sms-skeleton-bar')).toBe(30);

    const kpiHtml = renderToStaticMarkup(createElement(LoadingSkeleton, { variant: 'kpi' }));
    expect(kpiHtml).toContain('role="status"');
    expect(kpiHtml).toContain('aria-busy="true"');
    expect(kpiHtml).toContain('sr-only');
    expect(kpiHtml).toContain('bg-fk-surface');
    expect(countOccurrences(kpiHtml, 'sms-skeleton-bar')).toBe(3);
  });

  it('renders EmptyState card (no border-dashed), plain, quiet, and blank variants', () => {
    const action = createElement('button', { type: 'button' }, 'Add student');

    const cardHtml = renderToStaticMarkup(
      createElement(EmptyState, {
        title: 'No students',
        description: 'Enroll a student to begin.',
        action,
      })
    );
    expect(cardHtml).toContain('No students');
    expect(cardHtml).toContain('Enroll a student to begin.');
    expect(cardHtml).toContain('Add student');
    expect(cardHtml).toContain('border-line');
    expect(cardHtml).toContain('bg-fk-surface');
    expect(cardHtml).not.toContain('border-dashed');

    const plainHtml = renderToStaticMarkup(
      createElement(EmptyState, {
        variant: 'plain',
        title: 'No matches',
        description: 'Try another filter.',
      })
    );
    expect(plainHtml).toContain('No matches');
    expect(plainHtml).toContain('Try another filter.');
    expect(plainHtml).not.toContain('border-line');
    expect(plainHtml).not.toContain('bg-fk-surface');
    expect(plainHtml).not.toContain('border-dashed');

    const quietHtml = renderToStaticMarkup(
      createElement(EmptyState, {
        variant: 'quiet',
        title: 'No records yet',
        action,
      })
    );
    expect(quietHtml).toContain('No records yet');
    expect(quietHtml).toContain('Add student');
    expect(quietHtml).not.toContain('<h3');
    expect(quietHtml).not.toContain('border-dashed');

    const blankHtml = renderToStaticMarkup(
      createElement(EmptyState, {
        variant: 'blank',
        title: 'Hidden title',
      })
    );
    expect(blankHtml).toContain('aria-hidden="true"');
    expect(blankHtml).not.toContain('Hidden title');
  });

  it('renders Table refreshing indicator without leaking refreshing onto <table>, and omits it when idle', () => {
    const body = createElement(
      TableBody,
      null,
      createElement(TableRow, null, createElement(TableCell, null, 'Row 1'))
    );

    const refreshingHtml = renderToStaticMarkup(createElement(Table, { refreshing: true }, body));
    const refreshingTableTag = refreshingHtml.match(/<table\b[^>]*>/)?.[0] ?? '';
    expect(refreshingHtml).toContain('aria-busy="true"');
    expect(refreshingHtml).toContain('sms-refresh-bar');
    expect(refreshingTableTag).toContain('opacity-60');
    expect(refreshingTableTag).not.toMatch(/\brefreshing=/);

    const idleHtml = renderToStaticMarkup(createElement(Table, null, body));
    const idleTableTag = idleHtml.match(/<table\b[^>]*>/)?.[0] ?? '';
    expect(idleHtml).not.toContain('aria-busy=');
    expect(idleHtml).not.toContain('sms-refresh-bar');
    expect(idleTableTag).not.toContain('opacity-60');
    expect(idleTableTag).not.toMatch(/\brefreshing=/);
  });

  it('disables Prev and Next buttons in ListPagination while refreshing', () => {
    const refreshingHtml = renderToStaticMarkup(
      createElement(ListPagination, {
        page: 2,
        totalPages: 4,
        total: 80,
        pageSize: 25,
        onPageChange: () => {},
        refreshing: true,
      })
    );
    expect(refreshingHtml).toContain('26–50 of 80');
    expect(refreshingHtml).toContain('2 / 4');

    const refreshingButtons = refreshingHtml.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
    expect(refreshingButtons).toHaveLength(2);
    expect(refreshingButtons[0]).toContain('>Prev</button>');
    expect(refreshingButtons[0]).toMatch(/\sdisabled=""/);
    expect(refreshingButtons[1]).toContain('>Next</button>');
    expect(refreshingButtons[1]).toMatch(/\sdisabled=""/);

    const idleHtml = renderToStaticMarkup(
      createElement(ListPagination, {
        page: 2,
        totalPages: 4,
        total: 80,
        pageSize: 25,
        onPageChange: () => {},
      })
    );
    const idleButtons = idleHtml.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
    expect(idleButtons).toHaveLength(2);
    expect(idleButtons[0]).not.toMatch(/\sdisabled(?:=""|\s|>)/);
    expect(idleButtons[1]).not.toMatch(/\sdisabled(?:=""|\s|>)/);
  });

  it('renders RouteProgressBar initially hidden without next/navigation provider', () => {
    const html = renderToStaticMarkup(
      createElement(RouteProgressBar, { activePath: '/admin/students' })
    );
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('sms-refresh-bar');
    expect(html).toContain('opacity-0');
    expect(html).not.toContain('opacity-100');
  });

  it('renders PortalShell with sms-page-enter and without scroll-smooth', () => {
    const html = renderToStaticMarkup(
      createElement(
        PortalShell,
        {
          roleName: 'SUPER_ADMIN',
          pageTitle: 'Students',
          activePath: '/admin/students?tab=all',
        },
        createElement('div', null, 'Hi')
      )
    );
    expect(html).toContain('sms-page-enter');
    expect(html).not.toContain('scroll-smooth');
    expect(html).toContain('<div>Hi</div>');
  });
});
