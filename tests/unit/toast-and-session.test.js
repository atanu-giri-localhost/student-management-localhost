import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
}));

import {
  FLASH_TOAST_KEY,
  FLASH_TOAST_MAX_AGE_MS,
  consumeFlashToast,
  enqueueFlashToast,
} from '@/lib/ui/flash-toast';
import {
  DEFAULT_TOAST_DURATIONS,
  MAX_VISIBLE_TOASTS,
  TOAST_DEDUPE_WINDOW_MS,
  ToastProvider,
  getToastDuration,
  upsertToastList,
} from '@/components/ui/toast';
import {
  getFlashNoticeForReason,
  shouldRedirectOnAuthFailure,
} from '@/lib/auth/use-session';

function createMemoryStorage() {
  const store = new Map();
  return {
    store,
    getItem: vi.fn((key) => (store.has(key) ? store.get(key) : null)),
    setItem: vi.fn((key, value) => {
      store.set(key, String(value));
    }),
    removeItem: vi.fn((key) => {
      store.delete(key);
    }),
  };
}

function createFakeWindow({ pathname = '/', storage = createMemoryStorage() } = {}) {
  return {
    location: {
      pathname,
      replace: vi.fn(),
      assign: vi.fn(),
    },
    sessionStorage: storage,
  };
}

function makeJsonResponse(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('flash-toast utilities', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('round-trips valid variants, defaults invalid/missing variant to info, and preserves optional message/duration', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-25T10:00:00.000Z'));
    const storage = createMemoryStorage();
    vi.stubGlobal('window', createFakeWindow({ storage }));

    for (const variant of ['success', 'error', 'warning', 'info']) {
      enqueueFlashToast({ variant, title: `Title ${variant}`, message: `Msg ${variant}`, duration: 2500 });
      expect(consumeFlashToast()).toEqual({
        variant,
        title: `Title ${variant}`,
        message: `Msg ${variant}`,
        duration: 2500,
      });
    }

    // Defaults variant to 'info', message to '', and omits non-finite/missing duration.
    enqueueFlashToast({ title: 'Plain notice' });
    const plain = consumeFlashToast();
    expect(plain).toEqual({ variant: 'info', title: 'Plain notice', message: '' });
    expect('duration' in plain).toBe(false);

    enqueueFlashToast({ variant: 'invalid-variant', title: 'Fallback variant', duration: Number.NaN });
    const fallback = consumeFlashToast();
    expect(fallback).toEqual({ variant: 'info', title: 'Fallback variant', message: '' });
    expect('duration' in fallback).toBe(false);

    // Explicit sticky duration 0 is preserved.
    enqueueFlashToast({ variant: 'error', title: 'Sticky', duration: 0 });
    expect(consumeFlashToast()).toEqual({
      variant: 'error',
      title: 'Sticky',
      message: '',
      duration: 0,
    });
  });

  it('consumes each queued flash toast only once and ignores empty enqueue payloads', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', createFakeWindow({ storage }));

    enqueueFlashToast(null);
    enqueueFlashToast({ variant: 'warning', title: '' });
    expect(storage.setItem).not.toHaveBeenCalled();

    enqueueFlashToast({ variant: 'warning', title: 'Once only', message: 'Check once' });
    expect(consumeFlashToast()).toEqual({
      variant: 'warning',
      title: 'Once only',
      message: 'Check once',
    });
    expect(storage.store.has(FLASH_TOAST_KEY)).toBe(false);
    expect(consumeFlashToast()).toBeNull();
  });

  it('discards stale entries beyond FLASH_TOAST_MAX_AGE_MS and future skew beyond 5000ms while removing the key', () => {
    expect(FLASH_TOAST_MAX_AGE_MS).toBe(15_000);
    const storage = createMemoryStorage();
    vi.stubGlobal('window', createFakeWindow({ storage }));
    const nowMs = 1_000_000;

    // Exact max age boundary is accepted.
    storage.store.set(
      FLASH_TOAST_KEY,
      JSON.stringify({ variant: 'info', title: 'Boundary old', createdAt: nowMs - FLASH_TOAST_MAX_AGE_MS })
    );
    expect(consumeFlashToast(nowMs)).toEqual({
      variant: 'info',
      title: 'Boundary old',
      message: '',
    });

    // Older than max age is discarded and removed.
    storage.store.set(
      FLASH_TOAST_KEY,
      JSON.stringify({ variant: 'info', title: 'Too old', createdAt: nowMs - FLASH_TOAST_MAX_AGE_MS - 1 })
    );
    expect(consumeFlashToast(nowMs)).toBeNull();
    expect(storage.store.has(FLASH_TOAST_KEY)).toBe(false);

    // Exact 5000ms future clock skew boundary is accepted.
    storage.store.set(
      FLASH_TOAST_KEY,
      JSON.stringify({ variant: 'warning', title: 'Boundary future', createdAt: nowMs + 5_000 })
    );
    expect(consumeFlashToast(nowMs)).toEqual({
      variant: 'warning',
      title: 'Boundary future',
      message: '',
    });

    // Future skew > 5000ms is discarded and removed.
    storage.store.set(
      FLASH_TOAST_KEY,
      JSON.stringify({ variant: 'warning', title: 'Too far future', createdAt: nowMs + 5_001 })
    );
    expect(consumeFlashToast(nowMs)).toBeNull();
    expect(storage.store.has(FLASH_TOAST_KEY)).toBe(false);
  });

  it('discards malformed JSON, non-object JSON, invalid variant, missing/empty title, or bad createdAt and removes the key', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', createFakeWindow({ storage }));
    const nowMs = 1_000_000;

    const badPayloads = [
      '{not-json',
      'null',
      '[]',
      '"string-payload"',
      '42',
      'true',
      JSON.stringify({ variant: 'danger', title: 'Bad variant', createdAt: nowMs }),
      JSON.stringify({ variant: 123, title: 'Numeric variant', createdAt: nowMs }),
      JSON.stringify({ variant: 'info', createdAt: nowMs }),
      JSON.stringify({ variant: 'info', title: '', createdAt: nowMs }),
      JSON.stringify({ variant: 'info', title: '   ', createdAt: nowMs }),
      JSON.stringify({ variant: 'info', title: 999, createdAt: nowMs }),
      JSON.stringify({ variant: 'info', title: 'Missing timestamp' }),
      JSON.stringify({ variant: 'info', title: 'Non-numeric timestamp', createdAt: String(nowMs) }),
    ];

    for (const raw of badPayloads) {
      storage.store.set(FLASH_TOAST_KEY, raw);
      expect(consumeFlashToast(nowMs), `payload=${raw}`).toBeNull();
      expect(storage.store.has(FLASH_TOAST_KEY), `removed key for ${raw}`).toBe(false);
    }
  });

  it('is a graceful no-op when sessionStorage throws or window is undefined', () => {
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error('blocked');
      }),
      setItem: vi.fn(() => {
        throw new Error('quota exceeded');
      }),
      removeItem: vi.fn(() => {
        throw new Error('blocked');
      }),
    };
    vi.stubGlobal('window', createFakeWindow({ storage: throwingStorage }));

    expect(() => enqueueFlashToast({ variant: 'error', title: 'Safe fail' })).not.toThrow();
    expect(consumeFlashToast()).toBeNull();

    vi.stubGlobal('window', undefined);
    expect(() => enqueueFlashToast({ variant: 'info', title: 'SSR safe' })).not.toThrow();
    expect(consumeFlashToast()).toBeNull();
  });
});

describe('toast utilities and SSR provider', () => {
  it('resolves default durations per variant and applies explicit overrides', () => {
    expect(DEFAULT_TOAST_DURATIONS).toEqual({
      success: 4000,
      info: 4000,
      warning: 6000,
      error: 0,
    });

    expect(getToastDuration('success')).toBe(4000);
    expect(getToastDuration('info')).toBe(4000);
    expect(getToastDuration('warning')).toBe(6000);
    expect(getToastDuration('error')).toBe(0);
    expect(getToastDuration('unknown')).toBe(4000);

    expect(getToastDuration('success', 0)).toBe(0);
    expect(getToastDuration('error', 3000)).toBe(3000);
    expect(getToastDuration('info', 1500)).toBe(1500);

    // Non-finite / non-numeric overrides fall back to the variant default.
    expect(getToastDuration('success', Number.NaN)).toBe(4000);
    expect(getToastDuration('warning', Number.POSITIVE_INFINITY)).toBe(6000);
    expect(getToastDuration('info', Number.NEGATIVE_INFINITY)).toBe(4000);
    expect(getToastDuration('success', '2000')).toBe(4000);

    // Shipped behavior clamps finite negative durations to 0 (sticky) via `<= 0 ? 0`.
    expect(getToastDuration('success', -500)).toBe(0);
  });

  it('appends new toasts with count 1 and ignores empty/invalid incoming items', () => {
    const initial = upsertToastList([], { variant: 'success', title: 'Saved', message: 'Record saved' }, {
      id: 't1',
      nowMs: 1000,
    });
    expect(initial).toEqual([
      {
        id: 't1',
        variant: 'success',
        title: 'Saved',
        message: 'Record saved',
        duration: 4000,
        action: null,
        count: 1,
        createdAt: 1000,
        updatedAt: 1000,
        resetKey: 1000,
      },
    ]);

    expect(upsertToastList(initial, null)).toBe(initial);
    expect(upsertToastList(initial, { variant: 'info', title: '' })).toBe(initial);
  });

  it('deduplicates identical (variant, title, message) within TOAST_DEDUPE_WINDOW_MS and moves to end', () => {
    expect(TOAST_DEDUPE_WINDOW_MS).toBe(2000);
    const first = upsertToastList([], { variant: 'info', title: 'Syncing', message: 'Batch 1' }, {
      id: 't1',
      nowMs: 1000,
    });
    const withSecond = upsertToastList(first, { variant: 'success', title: 'Done', message: 'Ok' }, {
      id: 't2',
      nowMs: 1200,
    });

    // Exact boundary (1000 + 2000 = 3000) deduplicates, increments count, and moves t1 to end.
    const deduped = upsertToastList(
      withSecond,
      { variant: 'info', title: 'Syncing', message: 'Batch 1' },
      { id: 't3', nowMs: 3000 }
    );
    expect(deduped).toHaveLength(2);
    expect(deduped.map((item) => item.id)).toEqual(['t2', 't1']);
    expect(deduped[1]).toMatchObject({
      id: 't1',
      variant: 'info',
      title: 'Syncing',
      message: 'Batch 1',
      count: 2,
      createdAt: 1000,
      updatedAt: 3000,
      resetKey: 3000,
    });

    // Outside dedupe window (> 2000ms) appends a new toast.
    const afterWindow = upsertToastList(
      deduped,
      { variant: 'info', title: 'Syncing', message: 'Batch 1' },
      { id: 't4', nowMs: 3000 + TOAST_DEDUPE_WINDOW_MS + 1 }
    );
    expect(afterWindow).toHaveLength(3);
    expect(afterWindow[2]).toMatchObject({ id: 't4', count: 1 });

    // Differing variant, title, or message does not dedupe.
    const base = upsertToastList([], { variant: 'info', title: 'Notice', message: 'A' }, {
      id: 'b1',
      nowMs: 1000,
    });
    const diffVariant = upsertToastList(base, { variant: 'warning', title: 'Notice', message: 'A' }, {
      id: 'b2',
      nowMs: 1100,
    });
    const diffTitle = upsertToastList(diffVariant, { variant: 'info', title: 'Other', message: 'A' }, {
      id: 'b3',
      nowMs: 1200,
    });
    expect(diffTitle).toHaveLength(3);

    const diffMsg = upsertToastList(base, { variant: 'info', title: 'Notice', message: 'B' }, {
      id: 'b4',
      nowMs: 1100,
    });
    expect(diffMsg).toHaveLength(2);
  });

  it('caps queue at MAX_VISIBLE_TOASTS dropping oldest dismissable toast first, then oldest sticky', () => {
    expect(MAX_VISIBLE_TOASTS).toBe(3);

    // Sticky error stays visible when a 4th toast forces eviction of oldest dismissable toast.
    let list = [];
    list = upsertToastList(list, { variant: 'error', title: 'Err 1' }, { id: 'e1', nowMs: 100 });
    list = upsertToastList(list, { variant: 'info', title: 'Info 1' }, { id: 'i1', nowMs: 200 });
    list = upsertToastList(list, { variant: 'success', title: 'Ok 1' }, { id: 's1', nowMs: 300 });
    list = upsertToastList(list, { variant: 'warning', title: 'Warn 1' }, { id: 'w1', nowMs: 400 });
    expect(list.map((item) => item.id)).toEqual(['e1', 's1', 'w1']);

    // When all toasts are sticky (duration === 0), evicts the oldest overall.
    let stickyList = [];
    stickyList = upsertToastList(stickyList, { variant: 'error', title: 'Err 1' }, { id: 'e1', nowMs: 100 });
    stickyList = upsertToastList(stickyList, { variant: 'error', title: 'Err 2' }, { id: 'e2', nowMs: 200 });
    stickyList = upsertToastList(stickyList, { variant: 'error', title: 'Err 3' }, { id: 'e3', nowMs: 300 });
    stickyList = upsertToastList(stickyList, { variant: 'error', title: 'Err 4' }, { id: 'e4', nowMs: 400 });
    expect(stickyList.map((item) => item.id)).toEqual(['e2', 'e3', 'e4']);
  });

  it('renders ToastProvider cleanly under SSR renderToStaticMarkup', () => {
    const html = renderToStaticMarkup(
      createElement(ToastProvider, null, createElement('div', null, 'child'))
    );
    expect(html).toContain('<div>child</div>');
    expect(html).toContain('aria-label="Notifications"');
  });
});

describe('use-session helpers and unauthorized handler integration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('evaluates shouldRedirectOnAuthFailure for public auth paths, trailing slashes, invalid values, and protected routes', () => {
    for (const publicPath of ['/', '///', '/login', '/login/', '/verify-otp', '/verify-otp///', '', null, undefined, 42]) {
      expect(shouldRedirectOnAuthFailure(publicPath), `path=${String(publicPath)}`).toBe(false);
    }

    for (const protectedPath of [
      '/admin/dashboard',
      '/teacher/attendance',
      '/parent/fees',
      '/student/results',
      '/dashboard',
    ]) {
      expect(shouldRedirectOnAuthFailure(protectedPath), `path=${protectedPath}`).toBe(true);
    }
  });

  it('maps session exit reasons in getFlashNoticeForReason', () => {
    expect(getFlashNoticeForReason('expired')).toEqual({
      variant: 'warning',
      title: 'Session expired',
      message: 'Please sign in again to continue.',
    });
    expect(getFlashNoticeForReason('other_tab')).toEqual({
      variant: 'info',
      title: 'Signed out',
      message: 'You were signed out in another tab.',
    });
    expect(getFlashNoticeForReason('manual')).toBeNull();
    expect(getFlashNoticeForReason('unknown')).toBeNull();
    expect(getFlashNoticeForReason(undefined)).toBeNull();
  });

  it('redirects protected paths via location.replace("/") and writes expired flash toast on non-auth 401', async () => {
    vi.resetModules();
    const storage = createMemoryStorage();
    const fakeWindow = createFakeWindow({ pathname: '/admin/dashboard', storage });
    const mockFetch = vi.fn(() =>
      Promise.resolve(makeJsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401))
    );
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('fetch', mockFetch);

    const { apiFetch } = await import('@/lib/http/api-client');
    await import('@/lib/auth/use-session');
    const { consumeFlashToast: freshConsume } = await import('@/lib/ui/flash-toast');

    await expect(apiFetch('/api/v1/students')).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 401,
    });
    expect(fakeWindow.location.replace).toHaveBeenCalledTimes(1);
    expect(fakeWindow.location.replace).toHaveBeenCalledWith('/');
    expect(fakeWindow.location.assign).not.toHaveBeenCalled();

    expect(freshConsume()).toEqual({
      variant: 'warning',
      title: 'Session expired',
      message: 'Please sign in again to continue.',
    });

    // Repeated 401 while already redirecting does not call replace again.
    await expect(apiFetch('/api/v1/attendance')).rejects.toMatchObject({ status: 401 });
    expect(fakeWindow.location.replace).toHaveBeenCalledTimes(1);
  });

  it('does not redirect or enqueue flash toast on non-auth 401 when already on public auth paths', async () => {
    for (const pathname of ['/', '/login', '/verify-otp']) {
      vi.resetModules();
      const storage = createMemoryStorage();
      const fakeWindow = createFakeWindow({ pathname, storage });
      const mockFetch = vi.fn(() =>
        Promise.resolve(makeJsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401))
      );
      vi.stubGlobal('window', fakeWindow);
      vi.stubGlobal('fetch', mockFetch);

      const { apiFetch } = await import('@/lib/http/api-client');
      await import('@/lib/auth/use-session');

      await expect(apiFetch('/api/v1/students')).rejects.toMatchObject({ status: 401 });
      expect(fakeWindow.location.replace, `pathname=${pathname}`).not.toHaveBeenCalled();
      expect(fakeWindow.location.assign, `pathname=${pathname}`).not.toHaveBeenCalled();
      expect(storage.setItem, `pathname=${pathname}`).not.toHaveBeenCalled();
    }
  });

  it('returns null from probeActiveSession on 401 without calling location.replace or writing flash toast', async () => {
    vi.resetModules();
    const storage = createMemoryStorage();
    const fakeWindow = createFakeWindow({ pathname: '/admin/dashboard', storage });
    const mockFetch = vi.fn(() =>
      Promise.resolve(makeJsonResponse({ error: { code: 'UNAUTHORIZED', message: 'No session' } }, 401))
    );
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('fetch', mockFetch);

    const { probeActiveSession } = await import('@/lib/auth/use-session');

    await expect(probeActiveSession()).resolves.toBeNull();
    expect(fakeWindow.location.replace).not.toHaveBeenCalled();
    expect(fakeWindow.location.assign).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});
