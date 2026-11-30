'use client';

import { ThemeToggle } from '@/components/layout/theme-toggle';
import { LogoutIcon, MenuIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

const TOPBAR_ACTION_BUTTON_CLASSES =
  'inline-flex h-10 w-10 shrink-0 touch-manipulation items-center justify-center rounded-lg border border-slate-300 bg-white p-0 text-slate-700 transition-all duration-150 hover:border-blue-400 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:text-blue-300';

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
    <header className="flex h-14 shrink-0 touch-manipulation items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-4 dark:border-slate-800 dark:bg-slate-900">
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
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 sm:text-lg lg:hidden dark:text-slate-100">
          {title}
        </h1>
        {roleLabel ? (
          <p className="hidden truncate text-xs font-medium text-slate-500 lg:block dark:text-slate-400">
            {roleLabel}
          </p>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
        {rightSlot}
        <ThemeToggle />
        {userLabel ? (
          <div className="hidden text-right md:block">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{userLabel}</p>
            {roleLabel ? <p className="text-xs text-slate-500 dark:text-slate-400">{roleLabel}</p> : null}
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