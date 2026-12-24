'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/**
 * Pagination footer for paginated list pages.
 *
 * @param {{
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
      <span className="text-center text-xs text-fk-muted sm:text-left">
        {total === 0 ? 'No results' : `${from}–${to} of ${total}`}
      </span>
      <div className="flex w-full items-center gap-2 sm:w-auto sm:justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 max-sm:min-h-[44px] sm:flex-none"
          onClick={() => onPageChange(page - 1)}
          disabled={loading || page <= 1}
        >
          Prev
        </Button>
        <span className="whitespace-nowrap px-1 text-xs font-medium text-fk-ink">
          {page} / {totalPages}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 max-sm:min-h-[44px] sm:flex-none"
          onClick={() => onPageChange(page + 1)}
          disabled={loading || page >= totalPages}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

/**
 * Search box + filters + optional clear action and pagination bar for list pages.
 *
 * @param {{
 *   filters?: import('react').ReactNode,
 *   searchInput?: string,
 *   onSearchChange?: (value: string) => void,
 *   searchPlaceholder?: string,
 *   activeFilterCount?: number,
 *   onClearFilters?: () => void,
 *   page?: number,
 *   totalPages?: number,
 *   total?: number,
 *   pageSize?: number,
 *   onPageChange?: (page: number) => void,
 *   loading?: boolean,
 *   showPagination?: boolean,
 * }} props
 */
export function ListControls({
  filters,
  searchInput,
  onSearchChange,
  searchPlaceholder = 'Search…',
  activeFilterCount = 0,
  onClearFilters,
  page,
  totalPages,
  total,
  pageSize,
  onPageChange,
  loading = false,
  showPagination = true,
}) {
  const showSearch = typeof onSearchChange === 'function';
  const showClear = activeFilterCount > 0 && typeof onClearFilters === 'function';

  return (
    <div className="flex flex-col gap-3 border-b border-fk-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-1 sm:flex-wrap sm:items-center">
        {filters}
        {showSearch ? (
          <Input
            type="search"
            value={searchInput ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full min-w-48 border-fk-border bg-fk-tint max-sm:h-11 max-sm:text-base sm:h-9 sm:flex-1"
            aria-label="Search"
          />
        ) : null}
        {showClear ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearFilters}
            className="shrink-0 justify-self-start whitespace-nowrap text-fk-muted hover:text-fk-ink max-sm:min-h-[44px] sm:ml-auto"
          >
            Clear ({activeFilterCount})
          </Button>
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