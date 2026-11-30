import { cn } from '@/lib/utils';

const EMPTY_STATE_VARIANTS = {
  card: 'flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-900',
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
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      {description ? <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
