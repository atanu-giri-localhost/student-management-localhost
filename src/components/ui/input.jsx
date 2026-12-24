'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from '@/components/ui/icons';
import { formatDisplayDate, isValidCalendarDate, todayIsoDate } from '@/lib/dates/format';
import { cn } from '@/lib/utils';

const BASE_CLASSES =
  'flex h-10 w-full rounded-lg border bg-input-bg px-3 py-2 text-sm text-fk-ink placeholder:text-fk-muted transition-colors max-sm:h-11 max-sm:text-base';
const STATE_CLASSES =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-fk-canvas disabled:opacity-60';
const ERROR_CLASSES = 'border-fk-danger focus-visible:ring-fk-danger';
const NORMAL_CLASSES =
  'border-input-border hover:border-fk-gold/70 focus-visible:border-fk-gold focus-visible:ring-fk-gold/30';
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function pad2(value) {
  return String(value).padStart(2, '0');
}

function toIsoDate(year, month, day) {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
}

function parseIsoDate(value) {
  if (!isValidCalendarDate(value)) return null;
  const [year, month, day] = value.split('-').map((part) => Number.parseInt(part, 10));
  return { year, month: month - 1, day };
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addMonths(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function addDays(date, amount) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

function buildMonthDays(monthDate) {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPreviousMonth = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;

  return Array.from({ length: totalCells }, (_, index) => {
    const offset = index - firstWeekday + 1;
    if (offset < 1) {
      const day = daysInPreviousMonth + offset;
      return { date: new Date(year, month - 1, day), iso: toIsoDate(year, month - 1, day), outside: true };
    }
    if (offset > daysInMonth) {
      const day = offset - daysInMonth;
      return { date: new Date(year, month + 1, day), iso: toIsoDate(year, month + 1, day), outside: true };
    }
    return { date: new Date(year, month, offset), iso: toIsoDate(year, month, offset), outside: false };
  });
}

function DateCalendar({
  id,
  value,
  onChange,
  onCommit,
  disabled = false,
  hasError = false,
  min,
  max,
  placeholder,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  className,
}) {
  const selected = parseIsoDate(value);
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(() => {
    const parsed = parseIsoDate(value);
    return parsed ? new Date(parsed.year, parsed.month, 1) : startOfDay(new Date());
  });
  const [focusedIso, setFocusedIso] = useState(value || todayIsoDate());
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const gridRef = useRef(null);
  const popoverRef = useRef(null);
  const anchorRef = useRef(null);
  const [coords, setCoords] = useState({ left: 0, top: 0, width: 320, maxHeight: 380 });
  const monthSelectId = useId();
  const yearSelectId = useId();

  const days = useMemo(() => buildMonthDays(viewMonth), [viewMonth]);
  const today = todayIsoDate();
  const minDate = parseIsoDate(min || '');
  const maxDate = parseIsoDate(max || '');
  const displayValue = selected ? formatDisplayDate(value) : '';

  useEffect(() => {
    if (!open) return undefined;

    function reposition() {
      const rect = anchorRef.current;
      const node = popoverRef.current;
      if (!rect || !node) return;
      const margin = 8;
      const height = node.offsetHeight;
      const width = node.offsetWidth;
      let left = rect.left;
      if (left + width > window.innerWidth - margin) left = window.innerWidth - width - margin;
      if (left < margin) left = margin;
      let top = rect.bottom + 6;
      if (top + height > window.innerHeight - margin) {
        const above = rect.top - 6 - height;
        top = above >= margin ? above : Math.max(margin, window.innerHeight - height - margin);
      }
      setCoords({ left, top, width, maxHeight: Math.max(height, window.innerHeight - top - margin) });
    }

    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;

    function handlePointerDown(event) {
      if (
        !rootRef.current?.contains(event.target) &&
        !popoverRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      gridRef.current?.querySelector(`[data-iso="${focusedIso}"]`)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, focusedIso, viewMonth]);

  function isDisabledIso(iso) {
    const parsed = parseIsoDate(iso);
    if (!parsed) return true;
    const date = new Date(parsed.year, parsed.month, parsed.day);
    if (minDate && date < new Date(minDate.year, minDate.month, minDate.day)) return true;
    if (maxDate && date > new Date(maxDate.year, maxDate.month, maxDate.day)) return true;
    return false;
  }

  function chooseDate(iso) {
    if (isDisabledIso(iso)) return;
    setFocusedIso(iso);
    onChange?.({ target: { value: iso } });
    onCommit?.(iso);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function moveFocus(amount) {
    const parsed = parseIsoDate(focusedIso) || {
      year: viewMonth.getFullYear(),
      month: viewMonth.getMonth(),
      day: 1,
    };
    let next = addDays(new Date(parsed.year, parsed.month, parsed.day), amount);
    if (minDate && next < new Date(minDate.year, minDate.month, minDate.day)) {
      next = new Date(minDate.year, minDate.month, minDate.day);
    }
    if (maxDate && next > new Date(maxDate.year, maxDate.month, maxDate.day)) {
      next = new Date(maxDate.year, maxDate.month, maxDate.day);
    }
    const iso = toIsoDate(next.getFullYear(), next.getMonth(), next.getDate());
    setFocusedIso(iso);
    if (next.getMonth() !== viewMonth.getMonth() || next.getFullYear() !== viewMonth.getFullYear()) {
      setViewMonth(new Date(next.getFullYear(), next.getMonth(), 1));
    }
  }

  function handleGridKeyDown(event) {
    const keyMap = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    if (keyMap[event.key]) {
      event.preventDefault();
      moveFocus(keyMap[event.key]);
      return;
    }
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      const parsed = parseIsoDate(focusedIso);
      if (!parsed) return;
      const next = new Date(parsed.year, parsed.month + (event.key === 'PageUp' ? -1 : 1), 1);
      const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      next.setDate(Math.min(parsed.day, lastDay));
      const iso = toIsoDate(next.getFullYear(), next.getMonth(), next.getDate());
      setViewMonth(new Date(next.getFullYear(), next.getMonth(), 1));
      setFocusedIso(iso);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const parsed = parseIsoDate(focusedIso);
      if (!parsed) return;
      const current = new Date(parsed.year, parsed.month, parsed.day);
      const target =
        event.key === 'Home'
          ? addDays(current, -current.getDay())
          : addDays(current, 6 - current.getDay());
      const iso = toIsoDate(target.getFullYear(), target.getMonth(), target.getDate());
      setFocusedIso(iso);
      if (target.getMonth() !== viewMonth.getMonth() || target.getFullYear() !== viewMonth.getFullYear()) {
        setViewMonth(new Date(target.getFullYear(), target.getMonth(), 1));
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      chooseDate(focusedIso);
    }
  }

  const yearStart = 1900;
  const currentYear = new Date().getFullYear();
  const yearEnd = Math.max(2100, currentYear + 20, viewMonth.getFullYear() + 10);
  const years = Array.from({ length: yearEnd - yearStart + 1 }, (_, index) => yearStart + index);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          const parsed = parseIsoDate(value);
          const base = parsed ? new Date(parsed.year, parsed.month, 1) : startOfDay(new Date());
          setViewMonth(base);
          setFocusedIso(value || today);
          if (!open && triggerRef.current) {
            const rect = triggerRef.current.getBoundingClientRect();
            const margin = 8;
            const width = Math.min(320, window.innerWidth - 32);
            let left = rect.left;
            if (left + width > window.innerWidth - margin) left = window.innerWidth - width - margin;
            if (left < margin) left = margin;
            const estimatedHeight = 360;
            let top = rect.bottom + 6;
            let maxHeight = window.innerHeight - top - margin;
            if (maxHeight < estimatedHeight) {
              const aboveTop = rect.top - 6;
              if (aboveTop - estimatedHeight >= margin) {
                top = aboveTop - estimatedHeight;
                maxHeight = estimatedHeight;
              } else {
                top = rect.bottom + 6;
                maxHeight = Math.max(160, window.innerHeight - top - margin);
              }
            }
            setCoords({ left, top, width, maxHeight });
          }
          setOpen((current) => !current);
        }}
        className={cn(
          BASE_CLASSES,
          STATE_CLASSES,
          hasError ? ERROR_CLASSES : NORMAL_CLASSES,
          'justify-between pr-9 text-left',
          className
        )}
      >
        <span className={cn('truncate', !displayValue && 'text-fk-muted')}>
          {displayValue || placeholder || 'Select date'}
        </span>
        <CalendarIcon className="pointer-events-none absolute right-3 h-4 w-4 text-fk-muted" />
      </button>

      {open
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Choose date"
              style={{ left: coords.left, top: coords.top, width: coords.width, maxWidth: '100%', maxHeight: coords.maxHeight, overflowY: 'auto', overflowX: 'hidden' }}
              className="fixed z-[60] rounded-[16px] border border-fk-border bg-fk-surface p-3 shadow-card"
            >
            <div className="mb-2 grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] gap-2">
            <div>
              <label htmlFor={monthSelectId} className="sr-only">
                Month
              </label>
              <select
                id={monthSelectId}
                value={viewMonth.getMonth()}
                onChange={(event) => {
                  const month = Number.parseInt(event.target.value, 10);
                  setViewMonth(new Date(viewMonth.getFullYear(), month, 1));
                }}
                className="h-9 w-full rounded-lg border border-input-border bg-input-bg px-2 text-sm text-fk-ink outline-none focus:border-fk-gold focus:ring-2 focus:ring-fk-gold/30"
              >
                {MONTHS.map((month, index) => (
                  <option key={month} value={index}>
                    {month}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={yearSelectId} className="sr-only">
                Year
              </label>
              <select
                id={yearSelectId}
                value={viewMonth.getFullYear()}
                onChange={(event) => {
                  const year = Number.parseInt(event.target.value, 10);
                  setViewMonth(new Date(year, viewMonth.getMonth(), 1));
                }}
                className="h-9 w-full rounded-lg border border-input-border bg-input-bg px-2 text-sm text-fk-ink outline-none focus:border-fk-gold focus:ring-2 focus:ring-fk-gold/30"
              >
                {years.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setViewMonth((date) => addMonths(date, -1))}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-fk-muted hover:bg-fk-canvas hover:text-fk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60"
              >
                <ChevronLeftIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setViewMonth((date) => addMonths(date, 1))}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-fk-muted hover:bg-fk-canvas hover:text-fk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60"
              >
                <ChevronRightIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 pb-1 text-center text-[11px] font-semibold text-fk-muted">
            {WEEKDAYS.map((day) => (
              <div key={day}>{day}</div>
            ))}
          </div>
          <div ref={gridRef} role="group" aria-label="Calendar days" className="grid grid-cols-7 gap-1">
            {days.map((day) => {
              const disabledDay = isDisabledIso(day.iso);
              const isSelected = selected?.year === day.date.getFullYear()
                && selected?.month === day.date.getMonth()
                && selected?.day === day.date.getDate();
              const isToday = day.iso === today;
              return (
                <button
                  key={day.iso}
                  type="button"
                  data-iso={day.iso}
                  tabIndex={day.iso === focusedIso ? 0 : -1}
                  disabled={disabledDay}
                  aria-label={formatDisplayDate(day.iso)}
                  aria-pressed={isSelected}
                  onFocus={() => setFocusedIso(day.iso)}
                  onKeyDown={handleGridKeyDown}
                  onClick={() => chooseDate(day.iso)}
                  className={cn(
                    'flex h-9 items-center justify-center rounded-lg text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60',
                    isSelected
                      ? 'bg-fk-blue font-semibold text-white hover:bg-fk-blue-hover'
                      : day.outside
                        ? 'text-fk-muted/60 hover:bg-fk-tint'
                        : isToday
                          ? 'font-bold text-fk-blue hover:bg-fk-tint'
                          : 'text-fk-ink hover:bg-fk-tint',
                    disabledDay && 'cursor-not-allowed opacity-35 hover:bg-transparent'
                  )}
                >
                  {day.date.getDate()}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-fk-border pt-2">
            <button
              type="button"
              onClick={() => chooseDate(today)}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-fk-blue hover:bg-fk-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={isDisabledIso(today)}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              className="rounded-lg px-2 py-1 text-xs font-medium text-fk-muted hover:bg-fk-canvas hover:text-fk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60"
            >
              Close
            </button>
          </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

/**
 * Accessible text/date input. When `type="date"`, it renders a custom month
 * calendar popover while preserving the native `YYYY-MM-DD` value contract.
 *
 * @param {{
 *   className?: string,
 *   type?: string,
 *   hasError?: boolean,
 * } & Record<string, unknown>} props
 */
export function Input({ className, type = 'text', hasError = false, ...props }) {
  const stateClasses = hasError ? ERROR_CLASSES : NORMAL_CLASSES;

  if (type === 'date') {
    return (
      <DateCalendar
        {...props}
        hasError={hasError}
        className={className}
      />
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