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
        'rounded-xl border border-fk-border bg-fk-surface p-3 transition-colors hover:border-fk-blue sm:p-4   ',
        className
      )}
    >
      <p className="text-[11px] font-medium uppercase tracking-wider text-fk-muted sm:text-xs ">{title}</p>
      <p className="mt-1.5 text-xl font-bold tracking-tight text-fk-ink sm:mt-2 sm:text-3xl ">{value}</p>
      {subtitle ? <p className="mt-1 text-[11px] text-fk-muted sm:text-xs ">{subtitle}</p> : null}
    </div>
  );
}