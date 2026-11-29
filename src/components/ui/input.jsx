'use client';

import { useRef } from 'react';
import { CalendarIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

const BASE_CLASSES =
  'flex h-10 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500';
const STATE_CLASSES =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:opacity-60 dark:disabled:bg-slate-800';
const ERROR_CLASSES = 'border-rose-400 focus-visible:ring-rose-500';
const NORMAL_CLASSES =
  'border-slate-300 hover:border-slate-400 focus-visible:border-blue-500 focus-visible:ring-blue-600 dark:border-slate-700 dark:hover:border-slate-600';

/**
 * Accessible text/date input. When `type="date"`, a calendar button opens the
 * native date picker in browsers that support `showPicker()`.
 *
 * @param {{
 *   className?: string,
 *   type?: string,
 *   hasError?: boolean,
 * } & Record<string, unknown>} props
 */
export function Input({ className, type = 'text', hasError = false, ...props }) {
  const inputRef = useRef(null);

  const stateClasses = hasError ? ERROR_CLASSES : NORMAL_CLASSES;

  if (type === 'date') {
    return (
      <div className="relative">
        <input
          ref={inputRef}
          type="date"
          aria-invalid={hasError ? 'true' : undefined}
          className={cn(BASE_CLASSES, STATE_CLASSES, stateClasses, 'pr-10 [&::-webkit-calendar-picker-indicator]:hidden', className)}
          {...props}
        />
        <button
          type="button"
          aria-label="Open calendar"
          onClick={() => {
            const el = inputRef.current;
            if (!el) return;
            try {
              if (typeof el.showPicker === 'function') {
                el.showPicker();
              } else {
                el.focus();
              }
            } catch {
              el.focus();
            }
          }}
          className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <CalendarIcon className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <input
      type={type}
      aria-invalid={hasError ? 'true' : undefined}
      className={cn(BASE_CLASSES, STATE_CLASSES, stateClasses, className)}
      {...props}
    />
  );
}