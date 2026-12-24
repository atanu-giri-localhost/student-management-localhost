import { cn } from '@/lib/utils';

/**
 * Accessible multiline textarea control styled to match Input and Select tokens.
 *
 * @param {{
 *   className?: string,
 *   hasError?: boolean,
 *   rows?: number,
 * } & Record<string, unknown>} props
 */
export function Textarea({ className, hasError = false, rows = 3, ...props }) {
  return (
    <textarea
      rows={rows}
      aria-invalid={hasError ? 'true' : undefined}
      className={cn(
        'w-full resize-y rounded-lg border bg-input-bg px-3 py-2 text-sm text-fk-ink placeholder:text-fk-muted transition-colors max-sm:text-base',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold',
        'disabled:cursor-not-allowed disabled:opacity-60',
        hasError ? 'border-fk-danger' : 'border-input-border',
        className
      )}
      {...props}
    />
  );
}
