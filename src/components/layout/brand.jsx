import Link from 'next/link';
import { InstitutionIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * Institute brand lockup used on public and authentication pages.
 *
 * @param {{
 *   href?: string,
 *   compact?: boolean,
 *   className?: string,
 * }} props
 */
export function Brand({ href = '/', compact = false, className }) {
  return (
    <Link
      href={href}
      className={cn(
        'inline-flex min-w-0 items-center gap-3 rounded-lg transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue focus-visible:ring-offset-2',
        className
      )}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-fk-blue text-white">
        <InstitutionIcon className="h-5 w-5" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs font-semibold leading-tight text-fk-ink sm:text-sm ">
          Shri Ramkrishna Bhaban
        </span>
        {compact ? null : (
          <span className="mt-0.5 hidden truncate text-xs font-medium text-fk-muted sm:block ">
            Student Management System
          </span>
        )}
      </span>
    </Link>
  );
}