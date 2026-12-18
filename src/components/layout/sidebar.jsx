'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CloseIcon, ChevronRightIcon, LogoutIcon } from '@/components/ui/icons';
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
  const [expandedSub, setExpandedSub] = useState(null);

  return (
    <div
      className={cn(
        'flex h-full flex-col justify-between overflow-y-auto bg-fk-surface px-3 py-4 ',
        isMobile && 'overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]'
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-2 border-b border-fk-border pb-4 ">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold uppercase tracking-wider text-fk-blue ">
              {instituteName}
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-fk-ink ">{roleLabel}</p>
          </div>
          {isMobile && onCloseMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="flex min-h-[44px] min-w-[44px] shrink-0 touch-manipulation items-center justify-center rounded-lg text-fk-muted transition-colors hover:bg-fk-canvas hover:text-fk-ink lg:hidden   "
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
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-fk-muted ">
              {caption}
            </p>
          ) : null}
          {navItems.length > 0 ? (
            navItems.map((item) => {
              const hasSubItems = Array.isArray(item.subItems) && item.subItems.length > 0;
              const isActive =
                activePath === item.href ||
                (item.href !== '/' && activePath.startsWith(`${item.href}/`));
              const isExpanded = hasSubItems && expandedSub === item.href;

              if (hasSubItems) {
                return (
                  <div key={item.href} className="flex flex-col gap-1">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-haspopup="true"
                      onClick={() =>
                        setExpandedSub(isExpanded ? null : item.href)
                      }
                      className={cn(
                        'flex items-center gap-2 w-full rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150',
                        isMobile && 'min-h-[44px] touch-manipulation',
                        isActive ? 'bg-fk-blue/10 text-fk-blue-hover' : 'text-fk-muted hover:bg-fk-canvas hover:text-fk-blue-hover'
                      )}
                    >
                      {item.label}
                      <ChevronRightIcon
                        className={cn('h-3 w-3 shrink-0 transition-transform duration-200', isExpanded && 'rotate-90')}
                      />
                    </button>
                    {isExpanded && (
                      <div className="flex flex-col gap-0.5 ml-2 border-l border-fk-border pl-2">
                        {item.subItems.map((sub) => (
                          <Link
                            key={sub.href}
                            href={sub.href}
                            onClick={isMobile ? onCloseMobile : undefined}
                            className={cn(
                              'flex items-center rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                              'text-fk-muted hover:bg-fk-canvas hover:text-fk-blue-hover'
                            )}
                          >
                            {sub.label}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={isMobile ? onCloseMobile : undefined}
                  className={cn(
                    'flex items-center rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150',
                    isMobile && 'min-h-[44px] touch-manipulation',
                    isActive ? 'bg-fk-blue/10 text-fk-blue-hover  ' : 'text-fk-muted hover:bg-fk-canvas hover:text-fk-blue-hover   '
                  )}
                >
                  {item.label}
                </Link>
              );
            })
          ) : (
            <p className="px-3 py-2 text-xs text-fk-muted ">
              {isMobile ? 'No additional navigation items.' : 'Select a portal to view navigation.'}
            </p>
          )}
        </nav>
      </div>

      <div className="mt-4 border-t border-fk-border pt-4 ">
        {onLogout ? (
          <button
            type="button"
            onClick={onLogout}
            className={cn(
              'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-fk-muted transition-colors hover:bg-fk-danger/10 hover:text-fk-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-danger focus-visible:ring-offset-1   ',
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
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 overflow-y-auto border-r border-fk-border bg-fk-surface lg:block lg:w-64  ">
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
            className="fixed inset-0 bg-fk-footer/40 backdrop-blur-sm "
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative z-10 h-full w-64 max-w-[85vw] overflow-y-auto overscroll-contain border-r border-fk-border bg-fk-surface  "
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
