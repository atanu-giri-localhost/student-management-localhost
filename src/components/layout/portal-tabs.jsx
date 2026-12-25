'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';

/**
 * Run a UI update inside a same-document View Transition when supported and
 * reduced motion is not requested; otherwise run it directly.
 *
 * @param {() => void} callback
 */
function runWithViewTransition(callback) {
  if (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof document.startViewTransition === 'function' &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  ) {
    document.startViewTransition(callback);
    return;
  }
  callback();
}

/**
 * Horizontal scrollable underline tab bar shared across multi-section portal
 * pages. Renders `<Link>` when `tab.href` is supplied, otherwise a `<button>`.
 *
 * @param {{
 *   tabs: {
 *     key: string,
 *     label: import('react').ReactNode,
 *     count?: number,
 *     href?: string,
 *   }[],
 *   activeKey: string,
 *   onChange?: (key: string) => void,
 *   ariaLabel?: string,
 *   className?: string,
 * }} props
 */
export function PortalTabs({
  tabs = [],
  activeKey,
  onChange,
  ariaLabel = 'Sections',
  className,
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'flex items-center gap-1 overflow-x-auto border-b border-line sm:gap-2',
        className
      )}
    >
      {tabs.map((tab) => {
        const isActive = tab.key === activeKey;
        const tabClass = cn(
          'inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm transition-colors sm:min-h-[40px] sm:px-3.5',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold/60',
          isActive
            ? 'border-navy font-semibold text-navy'
            : 'border-transparent font-medium text-fk-muted hover:border-line hover:text-navy'
        );

        const content = (
          <>
            <span>{tab.label}</span>
            {typeof tab.count === 'number' ? (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums',
                  isActive ? 'bg-navy/10 text-navy' : 'bg-cream-2 text-fk-muted'
                )}
              >
                {tab.count}
              </span>
            ) : null}
          </>
        );

        if (tab.href) {
          return (
            <Link
              key={tab.key}
              href={tab.href}
              role="tab"
              aria-selected={isActive}
              aria-current={isActive ? 'page' : undefined}
              className={tabClass}
            >
              {content}
            </Link>
          );
        }

        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => {
              if (!onChange) return;
              if (tab.key === activeKey) {
                onChange(tab.key);
                return;
              }
              runWithViewTransition(() => onChange(tab.key));
            }}
            className={tabClass}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
