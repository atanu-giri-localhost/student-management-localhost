import { cn } from '@/lib/utils';

const BADGE_VARIANTS = {
  default: 'border-fk-border bg-fk-canvas text-fk-ink   ',
  success: 'border-fk-green bg-fk-green/10 text-fk-green   ',
  danger: 'border-fk-danger bg-fk-danger/10 text-fk-danger   ',
  warning: 'border-fk-gold bg-fk-gold/10 text-fk-gold   ',
  info: 'border-fk-blue bg-fk-blue/10 text-fk-blue-hover   ',
  primary: 'border-fk-blue bg-fk-blue/10 text-fk-blue-hover   ',
};

/**
 * Status badge matching FRONTEND_AND_UI_SPEC status accents.
 *
 * @param {{
 *   variant?: 'default' | 'success' | 'danger' | 'warning' | 'info' | 'primary',
 *   className?: string,
 *   children?: import('react').ReactNode,
 * } & Record<string, unknown>} props
 */
export function Badge({ variant = 'default', className, children, ...props }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium',
        BADGE_VARIANTS[variant] ?? BADGE_VARIANTS.default,
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}