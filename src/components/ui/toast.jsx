'use client';

import { useCallback, useState } from 'react';
import { CloseIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

const TOAST_STYLES = {
  success: 'border-fk-green bg-fk-green/10 text-fk-green   ',
  error: 'border-fk-danger bg-fk-danger/10 text-fk-danger   ',
  warning: 'border-fk-gold bg-fk-gold/10 text-fk-gold   ',
  info: 'border-fk-blue bg-fk-blue/10 text-fk-blue   ',
};

/**
 * Accessible status/alert notification banner.
 *
 * @param {{
 *   variant?: 'success' | 'error' | 'warning' | 'info',
 *   title: string,
 *   message?: string,
 *   onDismiss?: () => void,
 *   className?: string,
 * }} props
 */
export function ToastBanner({ variant = 'info', title, message, onDismiss, className }) {
  const isAlert = variant === 'error' || variant === 'warning';

  return (
    <div
      role={isAlert ? 'alert' : 'status'}
      aria-live={isAlert ? 'assertive' : 'polite'}
      className={cn(
        'flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm',
        TOAST_STYLES[variant] ?? TOAST_STYLES.info,
        className
      )}
    >
      <div>
        <p className="font-semibold">{title}</p>
        {message ? <p className="mt-1 opacity-90">{message}</p> : null}
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="rounded-md p-1 opacity-70 transition-opacity hover:opacity-100"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * Lightweight local toast state hook for forms and interactive sheets.
 */
export function useToastState() {
  const [toast, setToast] = useState(null);

  const showToast = useCallback((nextToast) => {
    setToast(nextToast);
  }, []);

  const clearToast = useCallback(() => {
    setToast(null);
  }, []);

  return { toast, showToast, clearToast };
}