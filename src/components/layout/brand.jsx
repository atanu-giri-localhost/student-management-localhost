import Link from 'next/link';
import { InstitutionIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * Institute brand lockup used on public and authentication pages.
 *
 * @param {{
 *   href?: string,
 *   compact?: boolean,
 *   subtitle?: string | false,
 *   className?: string,
 * }} props
 */
export function Brand({
  href = '/',
  compact = false,
  subtitle = 'Coaching Centre & Mess',
  className,
}) {
  const showSubtitle = !compact && Boolean(subtitle);

  return (
    <Link
      href={href}
      className={cn(
        'inline-flex min-w-0 items-center gap-3 rounded-lg transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2',
        className
      )}
    >
      <span
        className={cn(
          'flex shrink-0 items-center justify-center rounded-xl bg-navy text-gold-2 shadow-sm',
          compact ? 'h-9 w-9' : 'h-10 w-10'
        )}
        style={{ '--lbg': 'var(--navy)' }}
      >
        <InstitutionIcon className={compact ? 'h-5 w-5' : 'h-6 w-6'} />
      </span>
      <span className="min-w-0">
        <span
          className={cn(
            'block truncate font-serif font-bold leading-tight tracking-tight text-fk-ink',
            compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
          )}
        >
          Shri Ramkrishna Bhaban
        </span>
        {showSubtitle ? (
          <span className="mt-0.5 hidden items-center gap-1.5 text-xs font-medium text-fk-muted sm:flex">
            <span
              aria-hidden="true"
              className="h-0.5 w-4 shrink-0 rounded-full bg-gold"
            />
            <span className="truncate">{subtitle}</span>
          </span>
        ) : null}
      </span>
    </Link>
  );
}