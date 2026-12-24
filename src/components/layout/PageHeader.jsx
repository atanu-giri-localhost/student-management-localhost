import Link from 'next/link';
import { ArrowLeftIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * Shared portal page header matching the Super Admin dashboard typography,
 * cream session/context pill, description, and responsive action slot.
 *
 * @param {{
 *   title?: import('react').ReactNode,
 *   showTitle?: boolean,
 *   pill?: import('react').ReactNode,
 *   pillIcon?: import('react').ReactNode,
 *   description?: import('react').ReactNode,
 *   actions?: import('react').ReactNode,
 *   backLink?: { href: string, label?: string } | import('react').ReactNode,
 *   className?: string,
 * }} props
 */
export function PageHeader({
  title,
  showTitle = false,
  pill,
  pillIcon,
  description,
  actions,
  backLink,
  className,
}) {
  const hasTitle = Boolean(showTitle && title);
  const hasMeta = hasTitle || Boolean(pill) || Boolean(description);
  const hasRow = hasMeta || Boolean(actions);

  if (!backLink && !hasRow) {
    return null;
  }

  const isBackLinkConfig =
    Boolean(backLink) && typeof backLink === 'object' && typeof backLink.href === 'string';

  return (
    <div className={cn('space-y-2', className)}>
      {backLink ? (
        isBackLinkConfig ? (
          <Link
            href={backLink.href}
            className="inline-flex max-sm:min-h-[44px] items-center gap-1.5 rounded-md text-xs font-medium text-fk-muted transition-colors hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{backLink.label || 'Back'}</span>
          </Link>
        ) : (
          backLink
        )
      ) : null}

      {hasRow ? (
        <div
          className={cn(
            'flex flex-col gap-3 sm:flex-row sm:items-center',
            hasMeta ? 'sm:justify-between' : 'sm:justify-end'
          )}
        >
          {hasMeta ? (
            <div className="min-w-0 space-y-2">
              {hasTitle ? (
                <h2 className="font-serif text-2xl font-bold text-navy">{title}</h2>
              ) : null}
              {pill ? (
                <p className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-cream-2 px-3 py-1 text-xs font-medium text-navy">
                  {pillIcon ? (
                    <span className="inline-flex shrink-0 text-gold-text">{pillIcon}</span>
                  ) : null}
                  <span className="truncate">{pill}</span>
                </p>
              ) : null}
              {description ? (
                <p className="max-w-2xl text-sm text-fk-muted">{description}</p>
              ) : null}
            </div>
          ) : null}
          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
