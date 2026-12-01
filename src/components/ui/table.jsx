import { cn } from '@/lib/utils';

const TABLE_WRAPPER_VARIANTS = {
  default: 'w-full overflow-x-auto rounded-lg border border-fk-border bg-fk-surface  ',
  plain: 'w-full overflow-x-auto',
};

/**
 * Standard responsive data table wrapper.
 *
 * @param {{
 *   className?: string,
 *   variant?: 'default' | 'plain',
 *   children: import('react').ReactNode,
 * }} props
 */
export function Table({ className, variant = 'default', children, ...props }) {
  return (
    <div className={TABLE_WRAPPER_VARIANTS[variant] ?? TABLE_WRAPPER_VARIANTS.default}>
      <table className={cn('w-full min-w-full border-collapse text-left text-xs', className)} {...props}>
        {children}
      </table>
    </div>
  );
}

export function TableHeader({ className, children, ...props }) {
  return (
    <thead className={cn('border-b border-fk-border bg-fk-canvas text-xs font-semibold text-fk-muted   ', className)} {...props}>
      {children}
    </thead>
  );
}

export function TableBody({ className, children, ...props }) {
  return (
    <tbody className={cn('divide-y divide-fk-border ', className)} {...props}>
      {children}
    </tbody>
  );
}

export function TableRow({ className, children, ...props }) {
  return (
    <tr className={cn('transition hover:bg-fk-tint ', className)} {...props}>
      {children}
    </tr>
  );
}

export function TableHead({ className, children, ...props }) {
  return (
    <th scope="col" className={cn('whitespace-nowrap px-2 py-2.5', className)} {...props}>
      {children}
    </th>
  );
}

export function TableCell({ className, children, ...props }) {
  return (
    <td className={cn('whitespace-nowrap px-2 py-2.5 text-fk-ink ', className)} {...props}>
      {children}
    </td>
  );
}
