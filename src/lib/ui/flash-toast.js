export const FLASH_TOAST_KEY = 'sms_flash_toast';
export const FLASH_TOAST_MAX_AGE_MS = 15_000;

const VALID_VARIANTS = new Set(['success', 'error', 'warning', 'info']);
const MAX_CLOCK_SKEW_MS = 5_000;

/**
 * Queue a short-lived toast notification in sessionStorage so it survives a
 * full-page redirect or route change (e.g. session expiry -> landing page).
 *
 * @param {{
 *   variant?: 'success' | 'error' | 'warning' | 'info',
 *   title: string,
 *   message?: string,
 *   duration?: number,
 * }} payload
 */
export function enqueueFlashToast(payload) {
  if (typeof window === 'undefined' || !payload?.title) return;

  const variant = VALID_VARIANTS.has(payload.variant) ? payload.variant : 'info';
  const entry = {
    variant,
    title: String(payload.title),
    message: payload.message ? String(payload.message) : '',
    duration: typeof payload.duration === 'number' && Number.isFinite(payload.duration)
      ? payload.duration
      : undefined,
    createdAt: Date.now(),
  };

  try {
    window.sessionStorage.setItem(FLASH_TOAST_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage errors (private mode, quota exceeded, blocked storage).
  }
}

/**
 * Read and immediately remove any queued flash toast from sessionStorage.
 * Rejects malformed, invalid-variant, expired, or far-future entries.
 *
 * @param {number} [nowMs]
 * @returns {{
 *   variant: 'success' | 'error' | 'warning' | 'info',
 *   title: string,
 *   message: string,
 *   duration?: number,
 * } | null}
 */
export function consumeFlashToast(nowMs = Date.now()) {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.sessionStorage.getItem(FLASH_TOAST_KEY);
    window.sessionStorage.removeItem(FLASH_TOAST_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (typeof parsed.title !== 'string' || !parsed.title.trim()) return null;
    if (typeof parsed.variant !== 'string' || !VALID_VARIANTS.has(parsed.variant)) return null;
    if (
      typeof parsed.createdAt !== 'number' ||
      !Number.isFinite(parsed.createdAt) ||
      nowMs - parsed.createdAt > FLASH_TOAST_MAX_AGE_MS ||
      parsed.createdAt > nowMs + MAX_CLOCK_SKEW_MS
    ) {
      return null;
    }

    const duration =
      typeof parsed.duration === 'number' && Number.isFinite(parsed.duration)
        ? parsed.duration
        : undefined;

    return {
      variant: parsed.variant,
      title: parsed.title,
      message: typeof parsed.message === 'string' ? parsed.message : '',
      ...(duration !== undefined ? { duration } : {}),
    };
  } catch {
    return null;
  }
}
