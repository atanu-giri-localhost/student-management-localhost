'use client';

import { useEffect } from 'react';
import { CloseIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * Accessible modal dialog with Escape key close and backdrop dismissal.
 *
 * @param {{
 *   open: boolean,
 *   onClose?: () => void,
 *   title: string,
 *   description?: string,
 *   className?: string,
 *   titleClassName?: string,
 *   children?: import('react').ReactNode,
 * }} props
 */
export function Dialog({ open, onClose, title, description, className, titleClassName, children }) {
  useEffect(() => {
    if (!open || !onClose) return undefined;

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close modal overlay"
        onClick={() => onClose?.()}
        className="fixed inset-0 bg-fk-footer/50 backdrop-blur-[1px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[16px] border border-fk-border bg-fk-surface p-6 shadow-card',
          className
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-fk-border pb-4 ">
          <div>
            <h2 className={cn('font-serif text-lg font-semibold text-fk-ink', titleClassName)}>{title}</h2>
            {description ? <p className="mt-1 text-sm text-fk-muted ">{description}</p> : null}
          </div>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="rounded-lg p-1.5 text-fk-muted transition hover:bg-fk-canvas hover:text-fk-ink   "
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
