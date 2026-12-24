import { StatCard } from '@/components/data-display/stat-card';
import { cn } from '@/lib/utils';

const COLOR_CLASSES = {
  navy: 'text-navy',
  blue: 'text-fk-blue',
  green: 'text-fk-green',
  ink: 'text-fk-ink',
  danger: 'text-fk-danger',
  gold: 'text-gold-text',
  orange: 'text-fk-orange',
};

/**
 * Responsive KPI metric strip. The default `card` variant renders an airy grid
 * of Super Admin `StatCard` tiles; `plain` renders a compact hairline row for
 * use inside dialogs and tight summaries.
 *
 * @param {{
 *   items: {
 *     label: string,
 *     value: import('react').ReactNode,
 *     color?: keyof typeof COLOR_CLASSES,
 *     subtitle?: import('react').ReactNode,
 *     loading?: boolean,
 *     mobileHidden?: boolean,
 *   }[],
 *   variant?: 'card' | 'plain',
 *   className?: string,
 * }} props
 */
export function StatStrip({ items = [], variant = 'card', className }) {
  const mobileVisible = items.filter((item) => !item.mobileHidden);
  const mobileOddLastLabel =
    mobileVisible.length % 2 === 1 ? mobileVisible[mobileVisible.length - 1]?.label : null;
  const colCount = Math.min(Math.max(items.length, 1), 4);
  const gridStyle = { '--stat-cols': colCount };

  if (variant === 'plain') {
    const cells = items.map((item) => {
      const isMobileOddLast = item.label === mobileOddLastLabel;
      return (
        <div
          key={item.label}
          className={cn(
            'flex flex-col items-center gap-0.5 bg-fk-surface px-2 py-3 text-center',
            isMobileOddLast ? 'col-span-2 sm:col-span-1' : '',
            item.mobileHidden ? 'hidden sm:flex' : ''
          )}
        >
          <p className="text-[10px] font-medium uppercase tracking-wide text-fk-muted sm:text-xs">
            {item.label}
          </p>
          <p
            className={cn(
              'break-words text-sm font-bold leading-tight tabular-nums sm:text-2xl',
              COLOR_CLASSES[item.color] ?? COLOR_CLASSES.ink
            )}
          >
            {item.value}
          </p>
        </div>
      );
    });

    return (
      <div
        className={cn(
          'grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line p-0 sm:grid-cols-[repeat(var(--stat-cols),minmax(0,1fr))]',
          className
        )}
        style={gridStyle}
      >
        {cells}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-3 lg:gap-4',
        colCount >= 4
          ? 'lg:grid-cols-[repeat(var(--stat-cols),minmax(0,1fr))]'
          : 'sm:grid-cols-[repeat(var(--stat-cols),minmax(0,1fr))]',
        className
      )}
      style={gridStyle}
    >
      {items.map((item) => {
        const isMobileOddLast = item.label === mobileOddLastLabel;
        return (
          <StatCard
            key={item.label}
            label={item.label}
            value={item.value}
            tone={item.color || 'navy'}
            sub={item.subtitle}
            loading={item.loading}
            className={cn(
              isMobileOddLast ? 'col-span-2 sm:col-span-1' : '',
              item.mobileHidden ? 'hidden sm:block' : ''
            )}
          />
        );
      })}
    </div>
  );
}
