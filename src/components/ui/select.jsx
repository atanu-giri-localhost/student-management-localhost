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
        'flex h-10 w-full rounded-lg border bg-input-bg px-3 py-2 text-sm text-fk-ink transition-colors max-sm:h-11 max-sm:text-base',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1',
        'disabled:cursor-not-allowed disabled:bg-fk-canvas disabled:opacity-60',
        hasError
          ? 'border-fk-danger focus-visible:ring-fk-danger'
          : 'border-input-border hover:border-fk-gold/70 focus-visible:border-fk-gold focus-visible:ring-fk-gold/30',
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}