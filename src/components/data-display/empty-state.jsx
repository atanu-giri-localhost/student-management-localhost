import { cn } from '@/lib/utils';

const EMPTY_STATE_VARIANTS = {
  card: 'flex flex-col items-center justify-center rounded-2xl border border-line bg-fk-surface px-6 py-8 text-center',
  plain: 'flex flex-col items-center justify-center px-4 py-7 text-center',
};

/**
 * Standard empty-state display for tables, rosters, and report lists.
 *
 * @param {{
 *   title?: string,
 *   description?: string,
 *   action?: import('react').ReactNode,
 *   variant?: 'card' | 'plain' | 'quiet' | 'blank',
 *   className?: string,
 * }} props
 */
export function EmptyState({ title, description, action, variant = 'card', className }) {
  if (variant === 'blank') {
    return <div aria-hidden="true" className={cn('min-h-16 py-6', className)} />;
  }

  if (variant === 'quiet') {
    return (
      <div
        className={cn(
          'flex flex-wrap items-center justify-center gap-x-3 gap-y-2 px-4 py-6 text-center text-sm text-fk-muted',
          className
        )}
      >
        <span>{title}</span>
        {action ? <span className="inline-flex items-center">{action}</span> : null}
      </div>
    );
  }

  const isPlain = variant === 'plain';

  return (
    <div
      className={cn(
        EMPTY_STATE_VARIANTS[variant] ?? EMPTY_STATE_VARIANTS.card,
        className
      )}
    >
      <h3 className={isPlain ? 'text-sm font-medium text-fk-muted' : 'text-sm font-semibold text-fk-ink'}>
        {title}
      </h3>
      {description ? (
        <p
          className={
            isPlain
              ? 'mt-1 max-w-md text-xs text-fk-muted/85'
              : 'mt-1 max-w-md text-sm text-fk-muted'
          }
        >
          {description}
        </p>
      ) : null}
      {action ? <div className={isPlain ? 'mt-3' : 'mt-4'}>{action}</div> : null}
    </div>
  );
}
