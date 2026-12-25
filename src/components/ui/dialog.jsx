'use client';

import { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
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
  const titleId = useId();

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

  const content = (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain p-3 sm:p-4">
      <button
        type="button"
        aria-label="Close modal overlay"
        onClick={() => onClose?.()}
        className="fixed inset-0 touch-none overflow-hidden overscroll-contain bg-navy/55 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-fk-border bg-fk-surface p-4 shadow-card sm:p-6',
          className
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-fk-border pb-4">
          <div>
            <h2 id={titleId} className={cn('font-serif text-lg font-semibold text-fk-ink', titleClassName)}>
              {title}
            </h2>
            {description ? <p className="mt-1 text-sm text-fk-muted">{description}</p> : null}
          </div>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="rounded-lg p-1.5 text-fk-muted transition hover:bg-fk-canvas hover:text-fk-ink"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
