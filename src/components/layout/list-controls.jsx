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
      <span className="text-center text-xs text-fk-muted sm:text-left ">
        {total === 0 ? 'No results' : `${from}–${to} of ${total}`}
      </span>
      <div className="flex w-full items-center gap-2 sm:w-auto sm:justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 sm:flex-none"
          onClick={() => onPageChange(page - 1)}
          disabled={loading || page <= 1}
        >
          Prev
        </Button>
        <span className="whitespace-nowrap px-1 text-xs font-medium text-fk-ink ">
          {page} / {totalPages}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 sm:flex-none"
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
    <div className="flex flex-col gap-3 border-b border-fk-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:px-5 ">
      <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
        {filters}
        {showSearch ? (
          <Input
            type="search"
            value={searchInput ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 w-full min-w-48 border-fk-blue/30 bg-fk-tint sm:flex-1"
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