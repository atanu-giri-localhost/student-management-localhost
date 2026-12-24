'use client';

import { CheckIcon, WalletIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

function toSafeCount(value) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

/**
 * Guided 3-step setup stepper for `/admin/finance?tab=setup`, paired with a
 * one-click `Check Student Balance` utility button alongside the setup flow.
 *
 * @param {{
 *   activeSubTab?: 'balances' | 'components' | 'structures' | 'overrides',
 *   onSelectSubTab?: (subTab: 'balances' | 'components' | 'structures' | 'overrides') => void,
 *   componentsCount?: number,
 *   structuresCount?: number,
 *   overridesCount?: number,
 *   loadingSummary?: boolean,
 * }} props
 */
export function FinanceSetupStepper({
  activeSubTab = 'components',
  onSelectSubTab,
  componentsCount = 0,
  structuresCount = 0,
  overridesCount = 0,
  loadingSummary = false,
}) {
  const safeComponentsCount = toSafeCount(componentsCount);
  const safeStructuresCount = toSafeCount(structuresCount);
  const safeOverridesCount = toSafeCount(overridesCount);

  const steps = [
    {
      id: 'components',
      shortTitle: 'Fee Types',
      title: '1. Fee Types',
      ready: safeComponentsCount > 0,
      subtext:
        safeComponentsCount > 0
          ? `${safeComponentsCount} ${safeComponentsCount === 1 ? 'type' : 'types'}`
          : loadingSummary
            ? 'Loading…'
            : 'Tuition, Mess',
    },
    {
      id: 'structures',
      shortTitle: 'Class Rates',
      title: '2. Monthly Class Rates',
      ready: safeStructuresCount > 0,
      subtext:
        safeStructuresCount > 0
          ? `${safeStructuresCount} ${safeStructuresCount === 1 ? 'rate' : 'rates'}`
          : loadingSummary
            ? 'Loading…'
            : 'Default fees',
    },
    {
      id: 'overrides',
      shortTitle: 'Custom',
      title: '3. Custom Student Rates',
      ready: safeOverridesCount > 0,
      subtext:
        safeOverridesCount > 0
          ? `${safeOverridesCount} ${safeOverridesCount === 1 ? 'custom rate' : 'custom rates'}`
          : loadingSummary
            ? 'Loading…'
            : 'Concessions',
    },
  ];

  const isBalanceActive = activeSubTab === 'balances';

  return (
    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-stretch">
      <nav
        aria-label="Fee rate setup steps"
        aria-busy={loadingSummary || undefined}
        className="grid flex-1 grid-cols-3 gap-1.5 sm:gap-2.5"
      >
        {steps.map((step, index) => {
          const isActive = activeSubTab === step.id;
          return (
            <button
              key={step.id}
              id={`setup-subtab-${step.id}`}
              type="button"
              aria-current={isActive ? 'step' : undefined}
              onClick={() => onSelectSubTab?.(step.id)}
              className={cn(
                'flex min-h-[44px] w-full touch-manipulation flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-all duration-150 sm:flex-row sm:gap-3 sm:p-3',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2',
                isActive
                  ? 'border-navy bg-cream-2'
                  : 'border-line bg-fk-surface hover:border-navy/40 hover:bg-cream/60'
              )}
            >
              {step.ready ? (
                <span
                  aria-hidden="true"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-fk-green bg-fk-green/10 text-fk-green sm:mt-0.5 sm:h-6 sm:w-6"
                >
                  <CheckIcon className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular-nums sm:mt-0.5 sm:h-6 sm:w-6 sm:text-xs',
                    isActive
                      ? 'border-navy bg-navy text-white'
                      : 'border-line bg-cream text-fk-muted',
                    loadingSummary ? 'animate-pulse' : ''
                  )}
                >
                  {index + 1}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    'block truncate text-[11px] font-semibold sm:hidden',
                    isActive ? 'text-navy' : 'text-fk-ink'
                  )}
                >
                  {step.shortTitle}
                </span>
                <span
                  className={cn(
                    'hidden truncate text-xs font-semibold sm:block sm:text-sm',
                    isActive ? 'text-navy' : 'text-fk-ink'
                  )}
                >
                  {step.title}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-fk-muted tabular-nums sm:text-xs">
                  {step.subtext}
                </span>
              </span>
            </button>
          );
        })}
      </nav>

      <div className="flex items-stretch lg:border-l lg:border-line lg:pl-2.5">
        <button
          id="setup-subtab-balances"
          type="button"
          aria-pressed={isBalanceActive}
          onClick={() => onSelectSubTab?.('balances')}
          className={cn(
            'flex min-h-[44px] w-full touch-manipulation items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all duration-150 sm:px-3.5 sm:py-3 lg:w-auto lg:min-w-[196px]',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2',
            isBalanceActive
              ? 'border-navy bg-cream-2'
              : 'border-line bg-cream/40 hover:border-navy/40 hover:bg-cream-2/70'
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
              isBalanceActive
                ? 'border-navy bg-navy text-white'
                : 'border-line bg-fk-surface text-navy'
            )}
          >
            <WalletIcon className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                'block truncate text-xs font-semibold sm:text-sm',
                isBalanceActive ? 'text-navy' : 'text-fk-ink'
              )}
            >
              Check Student Balance
            </span>
            <span className="mt-0.5 block truncate text-xs text-fk-muted">
              Quick ledger lookup
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}
