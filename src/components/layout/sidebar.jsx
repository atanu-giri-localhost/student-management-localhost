'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  InstitutionIcon,
  LogoutIcon,
} from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * Core portal routes that keep default Next.js viewport prefetching enabled.
 * Secondary sidebar links disable automatic prefetch to avoid mobile request bursts.
 */
export const CORE_PREFETCH_HREFS = new Set([
  '/admin/dashboard',
  '/admin/students',
  '/admin/attendance',
  '/admin/finance',
  '/teacher/dashboard',
  '/teacher/attendance',
  '/parent/dashboard',
  '/student/dashboard',
]);

/**
 * Determine whether a child sub-navigation link matches the current activePath.
 * Bare group paths match `defaultChildHref` when provided (falling back to
 * `/admin/academics` -> `/admin/academics?tab=sessions` for 2-arg callers).
 *
 * @param {string} childHref
 * @param {string} activePath
 * @param {string} [defaultChildHref]
 * @returns {boolean}
 */
export function isChildHrefActive(childHref, activePath, defaultChildHref) {
  const normalizedActivePath = String(activePath || '');
  if (normalizedActivePath === childHref) {
    return true;
  }
  if (defaultChildHref) {
    const childBasePath = String(childHref || '').split('?')[0];
    return normalizedActivePath === childBasePath && childHref === defaultChildHref;
  }
  return (
    normalizedActivePath === '/admin/academics' &&
    childHref === '/admin/academics?tab=sessions'
  );
}

/**
 * Determine whether a collapsible navigation group is active for the current activePath.
 *
 * @param {{ href: string, children?: { href: string }[] }} item
 * @param {string} activePath
 * @returns {boolean}
 */
export function isNavGroupActive(item, activePath) {
  const normalizedActivePath = String(activePath || '');
  const basePath = normalizedActivePath.split('?')[0];
  if (
    basePath === item.href ||
    (item.href !== '/' && normalizedActivePath.startsWith(`${item.href}/`))
  ) {
    return true;
  }
  if (!Array.isArray(item.children) || item.children.length === 0) {
    return false;
  }
  const defaultChildHref = item.children[0]?.href;
  return item.children.some((c) =>
    isChildHrefActive(c.href, normalizedActivePath, defaultChildHref)
  );
}

/**
 * Shared inner navigation content for desktop sidebar and mobile drawer.
 */
function SidebarContent({
  navItems,
  caption,
  isMobile = false,
  activePath = '',
  openGroups = {},
  onToggleGroup,
  roleLabel = 'Portal',
  instituteName = 'Shri Ramkrishna Bhaban',
  onCloseMobile,
  onLogout,
}) {
  const navIdPrefix = useId();
  const normalizedActivePath = String(activePath || '');
  const basePath = normalizedActivePath.split('?')[0];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-fk-surface">
      <div
        className={cn(
          'flex shrink-0 items-start justify-between gap-2 border-b border-fk-border',
          isMobile
            ? 'pt-[max(1rem,env(safe-area-inset-top))] pr-3 pb-4 pl-[max(0.75rem,env(safe-area-inset-left))]'
            : 'px-3 pt-4 pb-4'
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy text-gold-2 shadow-sm"
            style={{ '--lbg': 'var(--navy)' }}
          >
            <InstitutionIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-serif text-sm font-bold leading-tight tracking-tight text-navy">
              {instituteName}
            </p>
            <p className="mt-0.5 truncate text-xs font-medium text-gold-text">{roleLabel}</p>
          </div>
        </div>
        {isMobile && onCloseMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="flex min-h-[44px] min-w-[44px] shrink-0 touch-manipulation items-center justify-center rounded-lg text-fk-muted transition-colors hover:bg-cream-2 hover:text-navy lg:hidden"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      <nav
        aria-label={isMobile ? 'Secondary portal navigation' : 'Portal navigation'}
        className={cn(
          'sms-sidebar-scroll flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain',
          isMobile ? 'py-4 pr-3 pl-[max(0.75rem,env(safe-area-inset-left))]' : 'px-3 py-4'
        )}
      >
          {caption ? (
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-fk-muted">
              {caption}
            </p>
          ) : null}
          {navItems.length > 0 ? (
            navItems.map((item, index) => {
              const hasChildren = Array.isArray(item.children) && item.children.length > 0;
              if (hasChildren) {
                const isGroupActive = isNavGroupActive(item, normalizedActivePath);
                const isExpanded = Boolean(openGroups[item.href]);
                const panelId = `${navIdPrefix}-group-${index}`;
                const ChevronIcon = isExpanded ? ChevronDownIcon : ChevronRightIcon;

                return (
                  <div key={item.href}>
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={panelId}
                      onClick={() => onToggleGroup?.(item.href)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-lg border-l-2 px-3 py-2 text-left text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue focus-visible:ring-offset-1',
                        isMobile && 'min-h-[44px] touch-manipulation',
                        isGroupActive
                          ? 'border-gold bg-cream-2/80 font-semibold text-navy'
                          : 'border-transparent text-fk-muted hover:bg-cream-2/60 hover:text-navy'
                      )}
                    >
                      <span className="truncate">{item.label}</span>
                      <ChevronIcon className="h-4 w-4 shrink-0" />
                    </button>

                    {isExpanded ? (
                      <ul
                        id={panelId}
                        className="mt-1 ml-3 flex flex-col gap-0.5 border-l border-line pl-2.5"
                      >
                        {item.children.map((child) => {
                          const childActive = isChildHrefActive(
                            child.href,
                            normalizedActivePath,
                            item.children[0]?.href
                          );
                          const childBaseHref = String(child.href || '').split('?')[0];
                          return (
                            <li key={child.href}>
                              <Link
                                href={child.href}
                                prefetch={CORE_PREFETCH_HREFS.has(childBaseHref) ? undefined : false}
                                aria-current={childActive ? 'page' : undefined}
                                onClick={isMobile ? onCloseMobile : undefined}
                                className={cn(
                                  'flex items-center rounded-lg border-l-2 px-3 py-1.5 text-[13px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue focus-visible:ring-offset-1',
                                  isMobile && 'min-h-[44px] touch-manipulation',
                                  childActive
                                    ? 'border-gold bg-cream-2 font-semibold text-navy'
                                    : 'border-transparent text-fk-muted hover:bg-cream-2/60 hover:text-navy'
                                )}
                              >
                                {child.label}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </div>
                );
              }

              const isActive =
                basePath === item.href ||
                (item.href !== '/' && basePath.startsWith(`${item.href}/`));
              const baseHref = String(item.href || '').split('?')[0];
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={CORE_PREFETCH_HREFS.has(baseHref) ? undefined : false}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={isMobile ? onCloseMobile : undefined}
                  className={cn(
                    'flex items-center rounded-lg border-l-2 px-3 py-2 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue focus-visible:ring-offset-1',
                    isMobile && 'min-h-[44px] touch-manipulation',
                    isActive
                      ? 'border-gold bg-cream-2 font-semibold text-navy'
                      : 'border-transparent text-fk-muted hover:bg-cream-2/60 hover:text-navy'
                  )}
                >
                  {item.label}
                </Link>
              );
            })
          ) : (
            <p className="px-3 py-2 text-xs text-fk-muted">
              {isMobile ? 'No additional navigation items.' : 'Select a portal to view navigation.'}
            </p>
          )}
      </nav>

      <div
        className={cn(
          'shrink-0 border-t border-fk-border',
          isMobile
            ? 'pt-4 pr-3 pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))]'
            : 'px-3 pt-4 pb-4'
        )}
      >
        {onLogout ? (
          <button
            type="button"
            onClick={onLogout}
            className={cn(
              'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-fk-muted transition-colors hover:bg-fk-danger/10 hover:text-fk-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-danger focus-visible:ring-offset-1',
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
 *   items?: { label: string, href: string, children?: { label: string, href: string }[] }[],
 *   mobileItems?: { label: string, href: string, children?: { label: string, href: string }[] }[],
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
  const activeGroupHrefs = [];
  const seenGroupHrefs = new Set();
  for (const item of [...items, ...drawerItems]) {
    if (
      Array.isArray(item.children) &&
      item.children.length > 0 &&
      !seenGroupHrefs.has(item.href) &&
      isNavGroupActive(item, activePath)
    ) {
      seenGroupHrefs.add(item.href);
      activeGroupHrefs.push(item.href);
    }
  }
  const activeGroupHrefsKey = activeGroupHrefs.join('\0');

  const [openGroups, setOpenGroups] = useState(() => {
    const initial = {};
    for (const href of activeGroupHrefs) {
      initial[href] = true;
    }
    return initial;
  });

  useEffect(() => {
    if (!activeGroupHrefsKey) return;
    const hrefsToExpand = activeGroupHrefsKey.split('\0').filter(Boolean);
    // Keep manual collapses intact until activePath or active group membership changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpenGroups((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const href of hrefsToExpand) {
        if (!next[href]) {
          next[href] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [activePath, activeGroupHrefsKey]);

  function handleToggleGroup(groupHref) {
    setOpenGroups((prev) => ({
      ...prev,
      [groupHref]: !prev[groupHref],
    }));
  }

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
      <aside className="fixed inset-y-0 left-0 z-20 hidden overflow-hidden border-r border-fk-border bg-fk-surface lg:block lg:w-64">
        <SidebarContent
          navItems={items}
          activePath={activePath}
          openGroups={openGroups}
          onToggleGroup={handleToggleGroup}
          roleLabel={roleLabel}
          instituteName={instituteName}
          onLogout={onLogout}
        />
      </aside>

      {openMobile ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation overlay"
            onClick={onCloseMobile}
            className="fixed inset-0 touch-none bg-navy/45 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative z-10 h-full w-64 max-w-[85vw] overflow-hidden border-r border-fk-border bg-fk-surface"
          >
            <SidebarContent
              navItems={drawerItems}
              caption="More Navigation"
              isMobile
              activePath={activePath}
              openGroups={openGroups}
              onToggleGroup={handleToggleGroup}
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
