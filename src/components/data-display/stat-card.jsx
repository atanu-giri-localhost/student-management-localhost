import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const TONE_CLASSES = {
  navy: 'text-navy',
  green: 'text-fk-green',
  danger: 'text-fk-danger',
  gold: 'text-gold-text',
  blue: 'text-fk-blue',
  ink: 'text-fk-ink',
  orange: 'text-fk-orange',
};

/**
 * Super Admin KPI metric card matching the dashboard card design. Supports
 * both `label`/`sub` and legacy `title`/`subtitle` props.
 *
 * @param {{
 *   title?: string,
 *   label?: string,
 *   value: import('react').ReactNode,
 *   subtitle?: import('react').ReactNode,
 *   sub?: import('react').ReactNode,
 *   tone?: keyof typeof TONE_CLASSES,
 *   loading?: boolean,
 *   className?: string,
 * }} props
 */
export function StatCard({
  title,
  label,
  value,
  subtitle,
  sub,
  tone = 'navy',
  loading = false,
  className,
}) {
  const heading = label ?? title ?? '';
  const helper = sub ?? subtitle;
  const toneClass = TONE_CLASSES[tone] ?? TONE_CLASSES.navy;

  return (
    <Card className={cn('p-4 sm:p-5', className)}>
      <p className="text-xs font-medium uppercase tracking-wide text-fk-muted">{heading}</p>
      {loading ? (
        <div role="status" aria-label={`Loading ${heading}`} className="mt-2.5 space-y-2">
          <div className="h-8 w-24 animate-pulse rounded-md bg-cream-2" />
          <div className="h-3.5 w-28 animate-pulse rounded bg-cream-2" />
        </div>
      ) : (
        <>
          <p
            className={cn(
              'mt-2 break-words font-serif text-2xl font-bold leading-tight tabular-nums sm:text-3xl',
              toneClass
            )}
          >
            {value}
          </p>
          {helper ? <p className="mt-1.5 text-xs text-fk-muted">{helper}</p> : null}
        </>
      )}
    </Card>
  );
}
