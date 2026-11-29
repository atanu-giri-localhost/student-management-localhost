'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { CloseIcon, LogoutIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * Shared inner navigation content for desktop sidebar and mobile drawer.
 */
function SidebarContent({
  navItems,
  caption,
  isMobile = false,
  activePath = '',
  roleLabel = 'Portal',
  instituteName = 'Shri Ramkrishna Bhaban',
  onCloseMobile,
  onLogout,
}) {
  return (
    <div
      className={cn(
        'flex h-full flex-col justify-between overflow-y-auto bg-white px-3 py-4 dark:bg-slate-900',
        isMobile && 'overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]'
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              {instituteName}
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{roleLabel}</p>
          </div>
          {isMobile && onCloseMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="flex min-h-[44px] min-w-[44px] shrink-0 touch-manipulation items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <nav
          aria-label={isMobile ? 'Secondary portal navigation' : 'Portal navigation'}
          className="mt-4 flex flex-col gap-1"
        >
          {caption ? (
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {caption}
            </p>
          ) : null}
          {navItems.length > 0 ? (
            navItems.map((item) => {
              const isActive =
                activePath === item.href ||
                (item.href !== '/' && activePath.startsWith(`${item.href}/`));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={isMobile ? onCloseMobile : undefined}
                  className={cn(
                    'flex items-center rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150',
                    isMobile && 'min-h-[44px] touch-manipulation',
                    isActive
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-blue-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-blue-300'
                  )}
                >
                  {item.label}
                </Link>
              );
            })
          ) : (
            <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
              {isMobile ? 'No additional navigation items.' : 'Select a portal to view navigation.'}
            </p>
          )}
        </nav>
      </div>

      <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
        {onLogout ? (
          <button
            type="button"
            onClick={onLogout}
            className={cn(
              'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-1 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-300',
              isMobile && 'min-h-[44px] touch-manipulation'
            )}
          >
            <LogoutIcon className="h-4 w-4 shrink-0" />
            Sign out
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Responsive sidebar navigation panel for authenticated portals.
 * Desktop renders all `items`; mobile drawer renders `mobileItems` (defaulting to `items`).
 *
 * @param {{
 *   items?: { label: string, href: string }[],
 *   mobileItems?: { label: string, href: string }[],
 *   activePath?: string,
 *   roleLabel?: string,
 *   instituteName?: string,
 *   openMobile?: boolean,
 *   onCloseMobile?: () => void,
 *   onLogout?: () => void,
 * }} props
 */
export function Sidebar({
  items = [],
  mobileItems,
  activePath = '',
  roleLabel = 'Portal',
  instituteName = 'Shri Ramkrishna Bhaban',
  openMobile = false,
  onCloseMobile,
  onLogout,
}) {
  const drawerItems = Array.isArray(mobileItems) ? mobileItems : items;

  useEffect(() => {
    if (!openMobile || !onCloseMobile) return undefined;

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onCloseMobile();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openMobile, onCloseMobile]);

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 overflow-y-auto border-r border-slate-200 bg-white lg:block lg:w-64 dark:border-slate-800 dark:bg-slate-900">
        <SidebarContent
          navItems={items}
          activePath={activePath}
          roleLabel={roleLabel}
          instituteName={instituteName}
          onLogout={onLogout}
        />
      </aside>

      {openMobile ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation overlay"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm dark:bg-slate-950/60"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative z-10 h-full w-64 max-w-[85vw] overflow-y-auto overscroll-contain border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          >
            <SidebarContent
              navItems={drawerItems}
              caption="More Navigation"
              isMobile
              activePath={activePath}
              roleLabel={roleLabel}
              instituteName={instituteName}
              onCloseMobile={onCloseMobile}
              onLogout={onLogout}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
