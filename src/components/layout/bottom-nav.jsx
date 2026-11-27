'use client';

import Link from 'next/link';
import {
  BookOpenIcon,
  CheckIcon,
  GraduationCapIcon,
  InstitutionIcon,
  LockIcon,
  MenuIcon,
  ShieldIcon,
  TrendUpIcon,
  UsersIcon,
} from '@/components/ui/icons';
import { cn } from '@/lib/utils';

const ICON_BY_LABEL = {
  Dashboard: InstitutionIcon,
  Students: GraduationCapIcon,
  Parents: UsersIcon,
  Teachers: BookOpenIcon,
  Academics: BookOpenIcon,
  Attendance: CheckIcon,
  Examinations: TrendUpIcon,
  Timetable: BookOpenIcon,
  'Finance & Mess Fees': LockIcon,
  Reports: TrendUpIcon,
  'Audit Logs': ShieldIcon,
  'Users & Admins': UsersIcon,
  'My Classes': BookOpenIcon,
  'Daily Performance': TrendUpIcon,
  Profile: UsersIcon,
  'Child Profile': UsersIcon,
  Performance: TrendUpIcon,
  'Exam Results': GraduationCapIcon,
  'Fee Status (View Only)': LockIcon,
};

/**
 * Mobile-only bottom navigation for authenticated role portals.
 * Hidden on desktop (`lg:hidden`); the sidebar remains the desktop navigation.
 *
 * @param {{ items?: { label: string, href: string }[], activePath?: string }} props
 */
export function BottomNav({ items = [], activePath }) {
  if (!Array.isArray(items) || items.length === 0) return null;

  const visibleItems = items.slice(0, 5);

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-sm lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
    >
      <ul className="mx-auto flex max-w-md items-stretch justify-between px-1 pb-[env(safe-area-inset-bottom)]">
        {visibleItems.map((item) => {
          const Icon = ICON_BY_LABEL[item.label] ?? MenuIcon;
          const isActive = activePath === item.href;
          return (
            <li key={item.href} className="min-w-0 flex-1">
              <Link
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex h-14 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[10px] font-medium transition-colors',
                  isActive
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                )}
              >
                <Icon className="h-5 w-5" />
                <span className="w-full truncate text-center leading-tight">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}