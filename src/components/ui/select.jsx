import { cn } from '@/lib/utils';

/**
 * Accessible select control styled to match Input tokens.
 *
 * @param {{
 *   className?: string,
 *   hasError?: boolean,
 *   children?: import('react').ReactNode,
 * } & Record<string, unknown>} props
 */
export function Select({ className, hasError = false, children, ...props }) {
  return (
    <select
      aria-invalid={hasError ? 'true' : undefined}
      className={cn(
        'flex h-10 w-full rounded-lg border bg-fk-surface px-3 py-2 text-sm text-fk-ink transition-colors  ',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1',
        'disabled:cursor-not-allowed disabled:bg-fk-canvas disabled:opacity-60 ',
        hasError
          ? 'border-fk-danger focus-visible:ring-fk-danger'
          : 'border-fk-border hover:border-fk-border focus-visible:border-fk-blue focus-visible:ring-fk-blue  ',
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}