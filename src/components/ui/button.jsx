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
};

/**
 * Shared button class builder so links can be styled as buttons without
 * nesting interactive elements.
 *
 * @param {{
 *   variant?: 'default' | 'cta' | 'secondary' | 'outline' | 'ghost' | 'destructive',
 *   size?: 'sm' | 'md' | 'lg',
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
 *   size?: 'sm' | 'md' | 'lg',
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