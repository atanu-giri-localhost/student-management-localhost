import { cn } from '@/lib/utils';

/**
 * Dashboard metric summary card. The value is the visual anchor (large type);
 * the title is a quiet label above it, and the subtitle adds specifics below.
 *
 * @param {{
 *   title: string,
 *   value: string | number,
 *   subtitle?: string,
 *   className?: string,
 * }} props
 */
export function StatCard({ title, value, subtitle, className }) {
  return (
    <div
      className={cn(
        'rounded-[16px] border border-fk-border bg-fk-surface p-2.5 shadow-card transition-colors hover:border-fk-blue sm:p-4',
        className
      )}
    >
      <p className="text-[10px] font-medium uppercase tracking-wide text-fk-muted sm:text-xs sm:tracking-wider ">{title}</p>
      <p className="mt-1 text-lg font-bold tracking-tight text-fk-ink sm:mt-2 sm:text-3xl ">{value}</p>
      {subtitle ? <p className="mt-0.5 text-[10px] text-fk-muted sm:mt-1 sm:text-xs ">{subtitle}</p> : null}
    </div>
  );
}