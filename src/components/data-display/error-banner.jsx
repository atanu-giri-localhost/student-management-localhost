import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Accessible error state alert banner with optional retry button.
 *
 * @param {{
 *   title?: string,
 *   message: string,
 *   requestId?: string,
 *   onRetry?: () => void,
 *   className?: string,
 * }} props
 */
export function ErrorBanner({
  title = 'Something went wrong',
  message,
  requestId,
  onRetry,
  className,
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col justify-between gap-3 rounded-xl border border-fk-danger bg-fk-danger/10 p-4 text-sm text-fk-danger sm:flex-row sm:items-center   ',
        className
      )}
    >
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mt-1 text-fk-danger ">{message}</p>
        {requestId ? (
          <p className="mt-1 font-mono text-xs text-fk-danger ">Reference ID: {requestId}</p>
        ) : null}
      </div>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} className="shrink-0 bg-fk-surface   ">
          Try again
        </Button>
      ) : null}
    </div>
  );
}
