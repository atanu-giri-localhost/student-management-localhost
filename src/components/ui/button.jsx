import { cn } from '@/lib/utils';

const VARIANT_CLASSES = {
  default: 'bg-fk-blue text-white hover:bg-fk-blue-hover active:scale-[0.98] focus-visible:ring-fk-gold/60',
  cta: 'bg-gradient-to-b from-gold-2 to-gold text-navy border border-gold-dk hover:brightness-95 shadow-sm active:scale-[0.98] focus-visible:ring-fk-gold/60',
  secondary: 'bg-fk-canvas text-fk-ink hover:bg-fk-border active:scale-[0.98] focus-visible:ring-fk-gold/60',
  outline:
    'border border-fk-border bg-fk-surface text-fk-ink hover:border-fk-blue hover:text-fk-blue-hover active:scale-[0.98] focus-visible:ring-fk-gold/60',
  ghost: 'text-fk-ink hover:bg-fk-canvas hover:text-fk-blue-hover active:scale-[0.98] focus-visible:ring-fk-gold/60',
  destructive: 'bg-fk-danger text-white hover:opacity-90 active:scale-[0.98] focus-visible:ring-fk-danger',
};

const SIZE_CLASSES = {
  sm: 'h-8 px-3 text-xs',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-6 text-sm',
  icon: 'h-10 w-10 max-sm:h-11 max-sm:w-11 p-0 shrink-0',
};

/**
 * Shared action link class tokens matching the Super Admin dashboard buttons
 * while guaranteeing >=44px tap targets on narrow mobile screens.
 */
export const SECONDARY_ACTION_CLASS =
  'inline-flex h-10 max-sm:min-h-[44px] items-center gap-1.5 rounded-lg border border-line bg-white px-3.5 text-sm font-medium text-navy transition-colors hover:border-navy hover:bg-cream-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2';

export const PRIMARY_ACTION_CLASS =
  'inline-flex h-10 max-sm:min-h-[44px] items-center gap-1.5 rounded-lg bg-navy px-4 text-sm font-medium text-white transition-colors hover:bg-navy-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2';

/**
 * Shared button class builder so links can be styled as buttons without
 * nesting interactive elements.
 *
 * @param {{
 *   variant?: 'default' | 'cta' | 'secondary' | 'outline' | 'ghost' | 'destructive',
 *   size?: 'sm' | 'md' | 'lg' | 'icon',
 *   className?: string,
 * }} [options]
 * @returns {string}
 */
export function buttonVariants({ variant = 'default', size = 'md', className } = {}) {
  return cn(
    'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all duration-150',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
    'disabled:pointer-events-none disabled:opacity-50',
    VARIANT_CLASSES[variant] ?? VARIANT_CLASSES.default,
    SIZE_CLASSES[size] ?? SIZE_CLASSES.md,
    className
  );
}

/**
 * Accessible button component following Tailwind CSS v4 + shadcn/ui style tokens.
 *
 * @param {{
 *   variant?: 'default' | 'cta' | 'secondary' | 'outline' | 'ghost' | 'destructive',
 *   size?: 'sm' | 'md' | 'lg' | 'icon',
 *   className?: string,
 *   type?: 'button' | 'submit' | 'reset',
 *   disabled?: boolean,
 *   children?: import('react').ReactNode
 * } & Record<string, unknown>} props
 */
export function Button({
  variant = 'default',
  size = 'md',
  className,
  type = 'button',
  disabled = false,
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={buttonVariants({ variant, size, className })}
      {...props}
    >
      {children}
    </button>
  );
}