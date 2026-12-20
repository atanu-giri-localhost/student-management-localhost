'use client';

import { MenuIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

const TOPBAR_ACTION_BUTTON_CLASSES =
  'inline-flex h-10 w-10 shrink-0 touch-manipulation items-center justify-center rounded-lg border border-white/25 bg-white/10 p-0 text-white transition-all duration-150 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-2 focus-visible:ring-offset-2 focus-visible:ring-offset-navy active:scale-[0.98]';

/**
 * Top bar header for authenticated role portals.
 *
 * @param {{
 *   title: string,
 *   userLabel?: string,
 *   roleLabel?: string,
 *   onOpenMobileMenu?: () => void,
 *   rightSlot?: import('react').ReactNode,
 * }} props
 */
export function Topbar({
  title,
  userLabel,
  roleLabel,
  onOpenMobileMenu,
  rightSlot,
}) {
  return (
    <header className="flex h-14 shrink-0 touch-manipulation items-center justify-between gap-2 border-b-2 border-gold bg-navy px-3 text-white sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        {onOpenMobileMenu ? (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className={cn(TOPBAR_ACTION_BUTTON_CLASSES, 'lg:hidden')}
          >
            <MenuIcon className="h-4 w-4" />
          </button>
        ) : null}
        <h1 className="min-w-0 flex-1 truncate font-serif text-base font-bold tracking-tight text-white sm:text-xl">
          {title}
        </h1>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
        {rightSlot}
        {userLabel ? (
          <div className="hidden text-right md:block">
            <p className="text-sm font-medium text-white">{userLabel}</p>
            {roleLabel ? <p className="text-xs text-white/80">{roleLabel}</p> : null}
          </div>
        ) : null}
      </div>
    </header>
  );
}