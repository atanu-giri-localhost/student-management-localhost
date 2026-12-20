'use client';

import Link from 'next/link';
import {
  AwardIcon,
  BookOpenIcon,
  CalendarIcon,
  CheckIcon,
  GraduationCapIcon,
  HomeIcon,
  MenuIcon,
  ShieldCheckIcon,
  TrendUpIcon,
  UsersIcon,
  WalletIcon,
} from '@/components/ui/icons';
import { cn } from '@/lib/utils';

const ICON_BY_LABEL = {
  Dashboard: HomeIcon,
  'Finance & Mess Fees': WalletIcon,
  'Fee Status (View Only)': WalletIcon,
  Examinations: AwardIcon,
  'Exam Results': AwardIcon,
  Timetable: CalendarIcon,
  Attendance: CheckIcon,
  Students: GraduationCapIcon,
  'My Classes': BookOpenIcon,
  Teachers: BookOpenIcon,
  Academics: BookOpenIcon,
  'Users & Admins': UsersIcon,
  Parents: UsersIcon,
  Profile: UsersIcon,
  'Child Profile': UsersIcon,
  Reports: TrendUpIcon,
  Performance: TrendUpIcon,
  'Daily Performance': TrendUpIcon,
  Settings: ShieldCheckIcon,
};

/**
 * Mobile-only bottom navigation dock for authenticated role portals.
 * Hidden on desktop (`lg:hidden`); renders up to 5 primary items directly.
 *
 * @param {{
 *   items?: { label: string, mobileLabel?: string, href: string, matchHrefs?: string[] }[],
 *   activePath?: string,
 * }} props
 */
export function BottomNav({ items = [], activePath = '' }) {
  if (!Array.isArray(items) || items.length === 0) return null;

  const visibleItems = items.slice(0, 5);
  const baseActivePath = String(activePath || '').split('?')[0];

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="fixed inset-x-3 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-40 mx-auto max-w-md rounded-3xl border border-fk-border bg-fk-surface/95 shadow-card backdrop-blur-md lg:hidden"
    >
      <ul className="flex items-stretch justify-between gap-1 p-1.5">
        {visibleItems.map((item) => {
          const Icon = ICON_BY_LABEL[item.label] ?? MenuIcon;
          const matchesPath = (href) =>
            baseActivePath === href ||
            (href !== '/' && baseActivePath.startsWith(`${href}/`));
          const isActive =
            matchesPath(item.href) ||
            (Array.isArray(item.matchHrefs) && item.matchHrefs.some(matchesPath));
          const displayLabel = item.mobileLabel || item.label;

          return (
            <li key={item.href} className="min-w-0 flex-1">
              <Link
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                title={displayLabel !== item.label ? item.label : undefined}
                className={cn(
                  'relative flex min-h-[56px] w-full touch-manipulation flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 font-medium transition-all duration-150 active:scale-95',
                  isActive
                    ? 'bg-fk-blue/10 font-semibold text-fk-blue'
                    : 'text-fk-muted hover:bg-cream-2/60 hover:text-fk-blue'
                )}
              >
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-1 h-0.5 w-6 rounded-full bg-gold"
                  />
                ) : null}
                <Icon className="h-5 w-5 shrink-0" />
                <span className="w-full truncate text-center text-[10px] leading-none">
                  {displayLabel}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
