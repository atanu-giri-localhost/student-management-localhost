import { cn } from '@/lib/utils';

const CARD_ROW_WIDTHS = ['w-full', 'w-11/12', 'w-4/5', 'w-5/6', 'w-3/4'];
const TABLE_HEADER_WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3', 'w-3/5', 'w-1/2'];
const TABLE_CELL_WIDTHS = ['w-4/5', 'w-3/5', 'w-2/3', 'w-1/2', 'w-3/4'];

function normalizeCount(value, fallback, min = 0) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.floor(value));
}

/**
 * Reusable loading placeholder block for asynchronous cards, KPI tiles, and tables.
 *
 * @param {{
 *   rows?: number,
 *   variant?: 'card' | 'plain' | 'table' | 'kpi',
 *   columns?: number,
 *   className?: string,
 * }} props
 */
export function LoadingSkeleton({ rows = 3, variant = 'card', columns = 5, className }) {
  const safeRows = normalizeCount(rows, 3, 0);
  const safeColumns = normalizeCount(columns, 5, 1);

  if (variant === 'kpi') {
    return (
      <div
        role="status"
        aria-busy="true"
        className={cn(
          'rounded-2xl border border-fk-border bg-fk-surface p-4 sm:p-5',
          className
        )}
      >
        <span className="sr-only">Loading content…</span>
        <div aria-hidden="true">
          <div className="sms-skeleton-bar h-3 w-24 rounded" />
          <div className="sms-skeleton-bar mt-2.5 h-8 w-28 rounded-md sm:h-9" />
          <div className="sms-skeleton-bar mt-2 h-3 w-32 rounded" />
        </div>
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div
        role="status"
        aria-busy="true"
        className={cn('w-full overflow-hidden', className)}
      >
        <span className="sr-only">Loading content…</span>
        <div aria-hidden="true" className="w-full">
          <div className="flex items-center gap-4 border-b border-fk-border bg-fk-canvas px-4 py-3">
            {Array.from({ length: safeColumns }).map((_, colIndex) => (
              <div
                key={colIndex}
                className={colIndex === 0 ? 'flex-[1.4]' : 'flex-1'}
              >
                <div
                  className={cn(
                    'sms-skeleton-bar h-3 rounded',
                    TABLE_HEADER_WIDTHS[colIndex % TABLE_HEADER_WIDTHS.length]
                  )}
                />
              </div>
            ))}
          </div>
          {Array.from({ length: safeRows }).map((_, rowIndex) => (
            <div
              key={rowIndex}
              className="flex items-center gap-4 border-b border-fk-border px-4 py-3 last:border-b-0"
            >
              {Array.from({ length: safeColumns }).map((__, colIndex) => (
                <div
                  key={colIndex}
                  className={colIndex === 0 ? 'flex-[1.4]' : 'flex-1'}
                >
                  <div
                    className={cn(
                      'sms-skeleton-bar h-3.5 rounded',
                      TABLE_CELL_WIDTHS[(rowIndex + colIndex) % TABLE_CELL_WIDTHS.length]
                    )}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  const isPlain = variant === 'plain';

  return (
    <div
      role="status"
      aria-busy="true"
      className={cn(
        isPlain
          ? 'p-1'
          : 'rounded-2xl border border-fk-border bg-fk-surface p-5',
        className
      )}
    >
      <span className="sr-only">Loading content…</span>
      <div aria-hidden="true" className="space-y-3">
        <div className="sms-skeleton-bar h-4 w-1/3 rounded" />
        {Array.from({ length: safeRows }).map((_, index) => (
          <div
            key={index}
            className={cn(
              'sms-skeleton-bar h-4 rounded',
              CARD_ROW_WIDTHS[index % CARD_ROW_WIDTHS.length]
            )}
          />
        ))}
      </div>
    </div>
  );
}
