'use client';

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { usePathname } from 'next/navigation';
import {
  AlertTriangleIcon,
  CheckIcon,
  CloseIcon,
  InfoIcon,
} from '@/components/ui/icons';
import { consumeFlashToast } from '@/lib/ui/flash-toast';
import { cn } from '@/lib/utils';

export const DEFAULT_TOAST_DURATIONS = {
  success: 4000,
  info: 4000,
  warning: 6000,
  error: 0,
};

export const MAX_VISIBLE_TOASTS = 3;
export const TOAST_DEDUPE_WINDOW_MS = 2000;

const TOAST_STYLES = {
  success: 'border-fk-green bg-fk-green/10 text-fk-green',
  error: 'border-fk-danger bg-fk-danger/10 text-fk-danger',
  warning: 'border-fk-gold/50 bg-fk-gold/15 text-gold-text',
  info: 'border-fk-blue bg-fk-blue/10 text-fk-blue',
};

const TOAST_CARD_STYLES = {
  success: {
    border: 'border-l-fk-green',
    icon: 'text-fk-green',
    bar: 'bg-fk-green',
    Icon: CheckIcon,
  },
  error: {
    border: 'border-l-fk-danger',
    icon: 'text-fk-danger',
    bar: 'bg-fk-danger',
    Icon: AlertTriangleIcon,
  },
  warning: {
    border: 'border-l-gold',
    icon: 'text-gold-text',
    bar: 'bg-gold',
    Icon: AlertTriangleIcon,
  },
  info: {
    border: 'border-l-fk-blue',
    icon: 'text-fk-blue',
    bar: 'bg-fk-blue',
    Icon: InfoIcon,
  },
};

const NOOP_TOAST_API = {
  showToast: () => {},
  dismissToast: () => {},
  clearToasts: () => {},
};

const ToastContext = createContext(null);

function normalizeVariant(variant) {
  return Object.prototype.hasOwnProperty.call(DEFAULT_TOAST_DURATIONS, variant)
    ? variant
    : 'info';
}

/**
 * Resolve auto-dismiss duration in milliseconds (`0` means sticky).
 *
 * @param {string} variant
 * @param {number} [explicitDuration]
 * @returns {number}
 */
export function getToastDuration(variant, explicitDuration) {
  if (typeof explicitDuration === 'number' && Number.isFinite(explicitDuration)) {
    return explicitDuration <= 0 ? 0 : explicitDuration;
  }
  return DEFAULT_TOAST_DURATIONS[normalizeVariant(variant)];
}

/**
 * Pure toast queue reducer helper.
 * Deduplicates identical `(variant, title, message)` entries within
 * `TOAST_DEDUPE_WINDOW_MS` and caps the queue at `MAX_VISIBLE_TOASTS`,
 * evicting the oldest dismissable toast before falling back to the oldest overall.
 *
 * @param {Array<object>} prevList
 * @param {{
 *   variant?: 'success' | 'error' | 'warning' | 'info',
 *   title: string,
 *   message?: string,
 *   duration?: number,
 *   action?: { label: string, onClick: () => void } | null,
 * }} incoming
 * @param {{ id?: string, nowMs?: number }} [options]
 * @returns {Array<object>}
 */
export function upsertToastList(prevList, incoming, options = {}) {
  const list = Array.isArray(prevList) ? prevList : [];
  if (!incoming || !incoming.title) return list;

  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
  const variant = normalizeVariant(incoming.variant);
  const title = String(incoming.title);
  const message = incoming.message ? String(incoming.message) : '';
  const duration = getToastDuration(variant, incoming.duration);
  const action =
    incoming.action &&
    typeof incoming.action.label === 'string' &&
    typeof incoming.action.onClick === 'function'
      ? incoming.action
      : null;

  const matchIndex = list.findIndex(
    (item) =>
      item.variant === variant &&
      item.title === title &&
      item.message === message &&
      nowMs - item.updatedAt <= TOAST_DEDUPE_WINDOW_MS
  );

  let next;
  if (matchIndex !== -1) {
    const existing = list[matchIndex];
    const updated = {
      ...existing,
      duration,
      action: action ?? existing.action ?? null,
      count: (existing.count || 1) + 1,
      updatedAt: nowMs,
      resetKey: nowMs,
    };
    next = [...list.slice(0, matchIndex), ...list.slice(matchIndex + 1), updated];
  } else {
    const id = options.id ?? `toast-${nowMs}-${list.length + 1}`;
    next = [
      ...list,
      {
        id,
        variant,
        title,
        message,
        duration,
        action,
        count: 1,
        createdAt: nowMs,
        updatedAt: nowMs,
        resetKey: nowMs,
      },
    ];
  }

  while (next.length > MAX_VISIBLE_TOASTS) {
    const dropIndex = next.findIndex((item) => item.duration > 0);
    if (dropIndex !== -1) {
      next = [...next.slice(0, dropIndex), ...next.slice(dropIndex + 1)];
    } else {
      next = next.slice(1);
    }
  }

  return next;
}

function subscribeVisibility(callback) {
  if (typeof document === 'undefined') return () => {};
  document.addEventListener('visibilitychange', callback);
  return () => document.removeEventListener('visibilitychange', callback);
}

function getVisibilitySnapshot() {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

function getServerVisibilitySnapshot() {
  return false;
}

function ToastItem({ toast, onDismiss }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const isHidden = useSyncExternalStore(
    subscribeVisibility,
    getVisibilitySnapshot,
    getServerVisibilitySnapshot
  );

  const barRef = useRef(null);
  const timerStateRef = useRef({
    key: null,
    remainingMs: toast.duration,
    startedAt: null,
  });

  const isAlert = toast.variant === 'error' || toast.variant === 'warning';
  const paused = hovered || focused || isHidden;
  const style = TOAST_CARD_STYLES[toast.variant] ?? TOAST_CARD_STYLES.info;
  const IconComponent = style.Icon;

  useEffect(() => {
    if (toast.duration <= 0) {
      timerStateRef.current = { key: null, remainingMs: 0, startedAt: null };
      return undefined;
    }

    const cycleKey = `${toast.resetKey}:${toast.count}:${toast.duration}`;
    if (timerStateRef.current.key !== cycleKey) {
      timerStateRef.current = {
        key: cycleKey,
        remainingMs: toast.duration,
        startedAt: null,
      };
    }

    const remaining = Math.max(0, timerStateRef.current.remainingMs);
    const fraction = Math.max(0, Math.min(1, remaining / toast.duration));
    const barEl = barRef.current;

    if (paused) {
      if (barEl) {
        barEl.style.transition = 'none';
        barEl.style.transform = `scaleX(${fraction})`;
      }
      return undefined;
    }

    if (remaining <= 0) {
      const immediateId = window.setTimeout(() => onDismiss(toast.id), 0);
      return () => window.clearTimeout(immediateId);
    }

    timerStateRef.current.startedAt = Date.now();
    let rafId = null;

    if (barEl) {
      barEl.style.transition = 'none';
      barEl.style.transform = `scaleX(${fraction})`;
      rafId = window.requestAnimationFrame(() => {
        if (!barRef.current) return;
        barRef.current.getBoundingClientRect();
        barRef.current.style.transition = `transform ${remaining}ms linear`;
        barRef.current.style.transform = 'scaleX(0)';
      });
    }

    const timeoutId = window.setTimeout(() => {
      timerStateRef.current.remainingMs = 0;
      timerStateRef.current.startedAt = null;
      onDismiss(toast.id);
    }, remaining);

    return () => {
      window.clearTimeout(timeoutId);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (timerStateRef.current.startedAt !== null) {
        const elapsed = Date.now() - timerStateRef.current.startedAt;
        timerStateRef.current.remainingMs = Math.max(
          0,
          timerStateRef.current.remainingMs - elapsed
        );
        timerStateRef.current.startedAt = null;
      }
    };
  }, [toast.id, toast.duration, toast.resetKey, toast.count, paused, onDismiss]);

  const handleFocus = () => setFocused(true);
  const handleBlur = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setFocused(false);
    }
  };

  return (
    <div
      role={isAlert ? 'alert' : 'status'}
      aria-live={isAlert ? 'assertive' : 'polite'}
      aria-atomic="true"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className={cn(
        'pointer-events-auto relative overflow-hidden rounded-xl border border-fk-border border-l-4 bg-fk-surface text-fk-ink shadow-lg transition-all duration-200 motion-reduce:transition-none',
        style.border
      )}
    >
      <div className="flex items-start gap-3 px-3.5 py-3">
        <IconComponent className={cn('mt-0.5 h-4 w-4 shrink-0', style.icon)} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-fk-ink">{toast.title}</p>
            {toast.count > 1 ? (
              <span className="inline-flex shrink-0 items-center rounded-full bg-fk-tint px-1.5 py-0.5 text-xs font-semibold leading-none text-fk-ink tabular-nums">
                ×{toast.count}
              </span>
            ) : null}
          </div>
          {toast.message ? (
            <p className="mt-0.5 text-xs leading-relaxed text-fk-muted">{toast.message}</p>
          ) : null}
          {toast.action ? (
            <button
              type="button"
              onClick={() => {
                toast.action.onClick();
                onDismiss(toast.id);
              }}
              className="mt-2 inline-flex min-h-8 items-center rounded-md border border-fk-border bg-fk-tint px-2.5 py-1 text-xs font-semibold text-fk-blue transition-colors hover:bg-cream-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fk-blue"
            >
              {toast.action.label}
            </button>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="Dismiss notification"
          className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-md text-fk-muted transition-colors hover:bg-fk-tint hover:text-fk-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fk-blue max-sm:min-h-11 max-sm:min-w-11"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>
      {toast.duration > 0 ? (
        <div
          aria-hidden="true"
          className="h-0.5 w-full bg-fk-tint motion-reduce:hidden"
        >
          <div
            ref={barRef}
            className={cn('h-full w-full origin-left', style.bar)}
            style={{ transform: 'scaleX(1)' }}
          />
        </div>
      ) : null}
    </div>
  );
}

function FlashToastListener({ onToast }) {
  const pathname = usePathname();

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      const flash = consumeFlashToast();
      if (flash) onToast(flash);
    }, 0);
    return () => window.clearTimeout(timerId);
  }, [pathname, onToast]);

  return null;
}

/**
 * Fixed top-right (top full-width on mobile) toast notification viewport.
 *
 * @param {{ toasts: Array<object>, onDismiss: (id: string) => void }} props
 */
export function ToastViewport({ toasts, onDismiss }) {
  return (
    <div
      aria-label="Notifications"
      className="pointer-events-none fixed inset-x-3 top-3 z-60 flex flex-col gap-2.5 pt-[env(safe-area-inset-top)] print:hidden lg:inset-x-auto lg:right-4 lg:top-4 lg:w-96 lg:pr-[env(safe-area-inset-right)]"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

/**
 * Global toast notification provider. Mount once in the root layout.
 *
 * @param {{ children: import('react').ReactNode }} props
 */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idCounterRef = useRef(0);

  const showToast = useCallback((incoming) => {
    if (!incoming || !incoming.title) return;
    idCounterRef.current += 1;
    const id = `toast-${idCounterRef.current}`;
    const nowMs = Date.now();
    setToasts((prev) => upsertToastList(prev, incoming, { id, nowMs }));
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const api = useMemo(
    () => ({ showToast, dismissToast, clearToasts }),
    [showToast, dismissToast, clearToasts]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <Suspense fallback={null}>
        <FlashToastListener onToast={showToast} />
      </Suspense>
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </ToastContext.Provider>
  );
}

/**
 * Access the global toast queue API. Returns safe no-ops outside `<ToastProvider>`.
 */
export function useToast() {
  const ctx = useContext(ToastContext);
  return ctx ?? NOOP_TOAST_API;
}

/**
 * Accessible standalone status/alert notification banner for inline page feedback.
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
 * Backward-compatible toast state hook.
 * When inside `<ToastProvider>`, delegates `showToast(next)` directly to the global
 * viewport and returns `toast: null` so inline `<ToastBanner>` elements stay hidden.
 * Falls back to local state when rendered outside `<ToastProvider>`.
 */
export function useToastState() {
  const ctx = useContext(ToastContext);
  const [localToast, setLocalToast] = useState(null);

  const showToast = useCallback(
    (nextToast) => {
      if (ctx) {
        ctx.showToast(nextToast);
        return;
      }
      setLocalToast(nextToast);
    },
    [ctx]
  );

  const clearToast = useCallback(() => {
    if (ctx) return;
    setLocalToast(null);
  }, [ctx]);

  return {
    toast: ctx ? null : localToast,
    showToast,
    clearToast,
  };
}
