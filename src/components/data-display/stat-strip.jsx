import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const COLOR_CLASSES = {
  blue: 'text-fk-blue',
  green: 'text-fk-green',
  ink: 'text-fk-ink',
  danger: 'text-fk-danger',
  gold: 'text-gold-text',
  orange: 'text-fk-orange',
};

/**
 * Minimal single-card metric strip: equal columns divided by thin lines,
 * each with a small label and a bold colored number. Replaces multi-card
 * stat grids for a cleaner, consistent look across all portals.
 *
 * @param {{
 *   items: { label: string, value: import('react').ReactNode, color?: keyof typeof COLOR_CLASSES, mobileHidden?: boolean }[],
 *   variant?: 'card' | 'plain',
 *   className?: string,
 * }} props
 */
export function StatStrip({ items = [], variant = 'card', className }) {
  const mobileVisible = items.filter((item) => !item.mobileHidden);
  const mobileOddLastLabel =
    mobileVisible.length % 2 === 1 ? mobileVisible[mobileVisible.length - 1]?.label : null;
  const gridStyle = { '--stat-cols': Math.max(items.length, 1) };
  const cells = items.map((item) => {
    const isMobileOddLast = item.label === mobileOddLastLabel;
    return (
      <div
        key={item.label}
        className={cn(
          'flex flex-col items-center gap-0.5 bg-fk-surface px-2 py-3 text-center',
          isMobileOddLast && 'col-span-2 sm:col-span-1',
          item.mobileHidden && 'hidden sm:flex'
        )}
      >
        <p className="text-[10px] font-medium uppercase tracking-wide text-fk-muted sm:text-xs">{item.label}</p>
        <p className={cn('break-words text-sm font-bold leading-tight sm:text-2xl', COLOR_CLASSES[item.color] || COLOR_CLASSES.ink)}>
          {item.value}
        </p>
      </div>
    );
  });

  if (variant === 'plain') {
    return (
      <div
        className={cn(
          'grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-fk-border bg-fk-border p-0 sm:grid-cols-[repeat(var(--stat-cols),minmax(0,1fr))]',
          className
        )}
        style={gridStyle}
      >
        {cells}
      </div>
    );
  }

  return (
    <Card className={className}>
      <CardContent
        className="grid grid-cols-2 gap-px overflow-hidden rounded-b-[16px] bg-fk-border p-0 sm:grid-cols-[repeat(var(--stat-cols),minmax(0,1fr))]"
        style={gridStyle}
      >
        {cells}
      </CardContent>
    </Card>
  );
}