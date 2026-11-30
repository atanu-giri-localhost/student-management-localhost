'use client';

import { LogoutIcon, MenuIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

const TOPBAR_ACTION_BUTTON_CLASSES =
  'inline-flex h-10 w-10 shrink-0 touch-manipulation items-center justify-center rounded-lg border border-white/30 bg-white/10 p-0 text-white transition-all duration-150 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 active:scale-[0.98]';

/**
 * Top bar header for authenticated role portals.
 *
 * @param {{
 *   title: string,
 *   userLabel?: string,
 *   roleLabel?: string,
 *   onOpenMobileMenu?: () => void,
 *   onLogout?: () => void,
 *   rightSlot?: import('react').ReactNode,
 * }} props
 */
export function Topbar({
  title,
  userLabel,
  roleLabel,
  onOpenMobileMenu,
  onLogout,
  rightSlot,
}) {
  return (
    <header className="flex h-14 shrink-0 touch-manipulation items-center justify-between gap-2 border-b border-fk-blue-hover bg-fk-blue px-3 text-white sm:px-4">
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
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold text-white sm:text-lg lg:hidden">
          {title}
        </h1>
        {roleLabel ? (
          <p className="hidden truncate text-xs font-medium text-white/80 lg:block">
            {roleLabel}
          </p>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
        {rightSlot}        {userLabel ? (
          <div className="hidden text-right md:block">
            <p className="text-sm font-medium text-white">{userLabel}</p>
            {roleLabel ? <p className="text-xs text-white/80">{roleLabel}</p> : null}
          </div>
        ) : null}
        {onLogout ? (
          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            className={cn(
              TOPBAR_ACTION_BUTTON_CLASSES,
              'gap-2 text-xs font-medium sm:h-8 sm:w-auto sm:px-3'
            )}
          >
            <LogoutIcon className="h-4 w-4 sm:hidden" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        ) : null}
      </div>
    </header>
  );
}