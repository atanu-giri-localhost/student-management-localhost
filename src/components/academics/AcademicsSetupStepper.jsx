'use client';

import { CheckIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * Guided 4-step setup stepper for `/admin/academics`.
 *
 * @param {{
 *   activeTab: 'sessions' | 'classes' | 'subjects' | 'curriculum',
 *   onSelectTab?: (tab: 'sessions' | 'classes' | 'subjects' | 'curriculum') => void,
 *   activeSessionName?: string,
 *   classesCount?: number,
 *   subjectsCount?: number,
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
  subjectsCount = 0,
  mappedSubjectsCount = 0,
  selectedClassLabel = '',
  loadingSummary = false,
}) {
  const sessionName = typeof activeSessionName === 'string' ? activeSessionName.trim() : '';
  const classLabel = typeof selectedClassLabel === 'string' ? selectedClassLabel.trim() : '';
  const safeClassesCount = Number.isFinite(Number(classesCount)) ? Math.max(0, Number(classesCount)) : 0;
  const safeSubjectsCount = Number.isFinite(Number(subjectsCount)) ? Math.max(0, Number(subjectsCount)) : 0;
  const safeMappedCount = Number.isFinite(Number(mappedSubjectsCount))
    ? Math.max(0, Number(mappedSubjectsCount))
    : 0;

  const steps = [
    {
      id: 'sessions',
      title: 'Step 1 · Academic Year',
      ready: Boolean(sessionName),
      subtext: sessionName
        ? `Active: ${sessionName}`
        : loadingSummary
          ? 'Loading…'
          : 'Create & activate year',
    },
    {
      id: 'classes',
      title: 'Step 2 · Classes',
      ready: safeClassesCount > 0,
      subtext:
        safeClassesCount > 0
          ? `${safeClassesCount} ${safeClassesCount === 1 ? 'class' : 'classes'}`
          : loadingSummary
            ? 'Loading…'
            : 'Add classes or batches',
    },
    {
      id: 'subjects',
      title: 'Step 3 · Subjects',
      ready: safeSubjectsCount > 0,
      subtext:
        safeSubjectsCount > 0
          ? `${safeSubjectsCount} ${safeSubjectsCount === 1 ? 'subject' : 'subjects'}`
          : loadingSummary
            ? 'Loading…'
            : 'Add your subjects',
    },
    {
      id: 'curriculum',
      title: 'Step 4 · Class Subjects & Teachers',
      ready: safeMappedCount > 0,
      subtext:
        safeMappedCount > 0
          ? `${safeMappedCount} assigned`
          : loadingSummary
            ? 'Loading…'
            : classLabel
              ? `Set up ${classLabel}`
              : 'Connect subjects & teachers',
    },
  ];

  return (
    <nav
      aria-label="Academics setup steps"
      aria-busy={loadingSummary || undefined}
      className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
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
              'flex min-h-[44px] w-full touch-manipulation items-start gap-3 rounded-xl border p-3 text-left transition-all duration-150',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue focus-visible:ring-offset-2',
              isActive
                ? 'border-fk-blue bg-fk-blue/10 ring-1 ring-fk-blue/25'
                : 'border-fk-border bg-fk-surface hover:border-fk-blue/50 hover:bg-fk-tint/60'
            )}
          >
            {step.ready ? (
              <span
                aria-hidden="true"
                className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-fk-green bg-fk-green/10 text-fk-green"
              >
                <CheckIcon className="h-3.5 w-3.5" />
              </span>
            ) : (
              <span
                aria-hidden="true"
                className={cn(
                  'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums',
                  isActive
                    ? 'border-fk-blue bg-fk-blue text-white'
                    : 'border-fk-border bg-fk-canvas text-fk-muted',
                  loadingSummary && 'animate-pulse'
                )}
              >
                {index + 1}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span
                className={cn(
                  'block truncate text-xs font-semibold sm:text-sm',
                  isActive ? 'text-fk-blue-hover' : 'text-fk-ink'
                )}
              >
                {step.title}
              </span>
              <span className="mt-0.5 block truncate text-xs text-fk-muted tabular-nums">
                {step.subtext}
              </span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}
