import { cn } from '@/lib/utils';

const EMPTY_STATE_VARIANTS = {
  card: 'flex flex-col items-center justify-center rounded-[16px] border border-dashed border-fk-border bg-fk-surface px-6 py-10 text-center',
  plain: 'flex flex-col items-center justify-center px-4 py-8 text-center',
};

/**
 * Standard empty-state card for tables, rosters, and report lists.
 *
 * @param {{
 *   title: string,
 *   description?: string,
 *   action?: import('react').ReactNode,
 *   variant?: 'card' | 'plain',
 *   className?: string,
 * }} props
 */
export function EmptyState({ title, description, action, variant = 'card', className }) {
  return (
    <div
      className={cn(
        EMPTY_STATE_VARIANTS[variant] ?? EMPTY_STATE_VARIANTS.card,
        className
      )}
    >
      <h3 className="text-sm font-semibold text-fk-ink ">{title}</h3>
      {description ? <p className="mt-1 max-w-md text-sm text-fk-muted ">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
