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
      title: '1. Fee Types',
      ready: safeComponentsCount > 0,
      subtext:
        safeComponentsCount > 0
          ? `${safeComponentsCount} ${safeComponentsCount === 1 ? 'fee type' : 'fee types'}`
          : loadingSummary
            ? 'Loading…'
            : 'Tuition, Mess, etc.',
    },
    {
      id: 'structures',
      title: '2. Monthly Class Rates',
      ready: safeStructuresCount > 0,
      subtext:
        safeStructuresCount > 0
          ? `${safeStructuresCount} ${safeStructuresCount === 1 ? 'rate' : 'rates'}`
          : loadingSummary
            ? 'Loading…'
            : 'Default monthly fees',
    },
    {
      id: 'overrides',
      title: '3. Custom Student Rates',
      ready: safeOverridesCount > 0,
      subtext:
        safeOverridesCount > 0
          ? `${safeOverridesCount} ${safeOverridesCount === 1 ? 'custom rate' : 'custom rates'}`
          : loadingSummary
            ? 'Loading…'
            : 'Optional concessions',
    },
  ];

  const isBalanceActive = activeSubTab === 'balances';

  return (
    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-stretch">
      <nav
        aria-label="Fee rate setup steps"
        aria-busy={loadingSummary || undefined}
        className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-3"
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
                'flex min-h-[44px] w-full touch-manipulation items-start gap-3 rounded-xl border p-3 text-left transition-all duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 focus-visible:ring-offset-2',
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
                    loadingSummary ? 'animate-pulse' : ''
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

      <div className="flex items-stretch lg:border-l lg:border-fk-border lg:pl-2.5">
        <button
          id="setup-subtab-balances"
          type="button"
          aria-pressed={isBalanceActive}
          onClick={() => onSelectSubTab?.('balances')}
          className={cn(
            'flex min-h-[44px] w-full touch-manipulation items-center gap-2.5 rounded-xl border px-3.5 py-3 text-left transition-all duration-150 lg:w-auto lg:min-w-[196px]',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 focus-visible:ring-offset-2',
            isBalanceActive
              ? 'border-fk-blue bg-fk-blue/10 ring-1 ring-fk-blue/25'
              : 'border-fk-border bg-fk-canvas hover:border-fk-blue/50 hover:bg-fk-tint/80'
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
              isBalanceActive
                ? 'border-fk-blue bg-fk-blue text-white'
                : 'border-fk-border bg-fk-surface text-fk-blue'
            )}
          >
            <WalletIcon className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                'block truncate text-xs font-semibold sm:text-sm',
                isBalanceActive ? 'text-fk-blue-hover' : 'text-fk-ink'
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
