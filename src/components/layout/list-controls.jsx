'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/**
 * Search box + filters + pagination footer for paginated list pages.
 *
 * @param {{
 *   filters?: import('react').ReactNode,
 *   searchInput?: string,
 *   onSearchChange?: (value: string) => void,
 *   searchPlaceholder?: string,
 *   page: number,
 *   totalPages: number,
 *   total: number,
 *   pageSize: number,
 *   onPageChange: (page: number) => void,
 *   loading?: boolean,
 * }} props
 */
export function ListPagination({ page, totalPages, total, pageSize, onPageChange, loading = false }) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-xs text-slate-500 dark:text-slate-400">
        {total === 0 ? 'No results' : `${from}–${to} of ${total}`}
      </span>
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onPageChange(page - 1)}
          disabled={loading || page <= 1}
        >
          Prev
        </Button>
        <span className="px-1 text-xs font-medium text-slate-700 dark:text-slate-300">
          {page} / {totalPages}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onPageChange(page + 1)}
          disabled={loading || page >= totalPages}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

export function ListControls({
  filters,
  searchInput,
  onSearchChange,
  searchPlaceholder = 'Search…',
  page,
  totalPages,
  total,
  pageSize,
  onPageChange,
  loading = false,
  showPagination = true,
}) {
  const showSearch = typeof onSearchChange === 'function';

  return (
    <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:px-5 dark:border-slate-700">
      <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
        {filters}
        {showSearch ? (
          <Input
            type="search"
            value={searchInput ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 w-full sm:max-w-xs"
            aria-label="Search"
          />
        ) : null}
      </div>

      {showPagination ? (
        <ListPagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          onPageChange={onPageChange}
          loading={loading}
        />
      ) : null}
    </div>
  );
}