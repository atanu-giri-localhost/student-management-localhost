'use client';

import { CheckIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * Compact 3-step setup progress strip for `/admin/academics`.
 *
 * @param {{
 *   activeTab: 'sessions' | 'classes' | 'curriculum',
 *   onSelectTab?: (tab: 'sessions' | 'classes' | 'curriculum') => void,
 *   activeSessionName?: string,
 *   classesCount?: number,
 *   mappedSubjectsCount?: number,
 *   selectedClassLabel?: string,
 *   loadingSummary?: boolean,
 * }} props
 */
export function AcademicsSetupStepper({
  activeTab = 'sessions',
  onSelectTab,
  activeSessionName = '',
  classesCount = 0,
  mappedSubjectsCount = 0,
  selectedClassLabel = '',
  loadingSummary = false,
}) {
  const sessionName = typeof activeSessionName === 'string' ? activeSessionName.trim() : '';
  const classLabel = typeof selectedClassLabel === 'string' ? selectedClassLabel.trim() : '';
  const safeClassesCount = Number.isFinite(Number(classesCount)) ? Math.max(0, Number(classesCount)) : 0;
  const safeMappedCount = Number.isFinite(Number(mappedSubjectsCount))
    ? Math.max(0, Number(mappedSubjectsCount))
    : 0;

  const steps = [
    {
      id: 'sessions',
      title: 'Academic Year',
      ready: Boolean(sessionName),
      subtext: sessionName
        ? `Active: ${sessionName}`
        : loadingSummary
          ? 'Loading…'
          : 'Create & activate',
    },
    {
      id: 'classes',
      title: 'Classes',
      ready: safeClassesCount > 0,
      subtext:
        safeClassesCount > 0
          ? `${safeClassesCount} ${safeClassesCount === 1 ? 'class' : 'classes'}`
          : loadingSummary
            ? 'Loading…'
            : 'Add classes',
    },
    {
      id: 'curriculum',
      title: 'Subjects & Teachers',
      ready: safeMappedCount > 0,
      subtext:
        safeMappedCount > 0
          ? `${safeMappedCount} assigned`
          : loadingSummary
            ? 'Loading…'
            : classLabel
              ? `Map ${classLabel}`
              : 'Map class subjects',
    },
  ];

  return (
    <nav
      aria-label="Academics setup steps"
      aria-busy={loadingSummary || undefined}
      className="flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-3 sm:overflow-visible sm:pb-0"
    >
      {steps.map((step, index) => {
        const isActive = activeTab === step.id;
        return (
          <button
            key={step.id}
            type="button"
            aria-current={isActive ? 'step' : undefined}
            onClick={() => onSelectTab?.(step.id)}
            className={cn(
              'flex min-h-[44px] shrink-0 touch-manipulation items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors sm:w-full sm:gap-2.5 sm:px-3.5 sm:py-2.5',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2',
              isActive
                ? 'border-navy bg-cream-2 ring-1 ring-navy/15'
                : 'border-line bg-white hover:border-navy/40 hover:bg-cream/60'
            )}
          >
            {step.ready ? (
              <span
                aria-hidden="true"
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-fk-green bg-fk-green/10 text-fk-green sm:h-6 sm:w-6"
              >
                <CheckIcon className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </span>
            ) : (
              <span
                aria-hidden="true"
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular-nums sm:h-6 sm:w-6 sm:text-xs',
                  isActive
                    ? 'border-navy bg-navy text-white'
                    : 'border-line bg-cream text-fk-muted',
                  loadingSummary ? 'animate-pulse' : ''
                )}
              >
                {index + 1}
              </span>
            )}
            <span className="min-w-0 sm:flex-1">
              <span
                className={cn(
                  'block whitespace-nowrap text-xs font-semibold sm:truncate',
                  isActive ? 'text-navy' : 'text-fk-ink'
                )}
              >
                {step.title}
              </span>
              <span className="block whitespace-nowrap text-[11px] text-fk-muted tabular-nums sm:truncate sm:text-xs">
                {step.subtext}
              </span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}
