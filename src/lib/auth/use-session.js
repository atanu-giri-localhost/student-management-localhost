'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSessionSeed } from '@/components/auth/session-seed-provider';
import { apiFetch, setUnauthorizedHandler } from '@/lib/http/api-client';
import { clearApiListCache } from '@/lib/auth/use-api-list';
import { enqueueFlashToast } from '@/lib/ui/flash-toast';

let cachedSessionPromise = null;
let cachedSessionData = null;
let lastVerifiedAt = 0;
let redirectingToHome = false;
let seedEpoch = 0;

const LOGOUT_CHANNEL_NAME = 'sms-auth-logout';
const PUBLIC_AUTH_PATHS = new Set(['/', '/login', '/verify-otp']);
const IDLE_RECHECK_MS = 60_000;

function broadcastLogout() {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(LOGOUT_CHANNEL_NAME);
    channel.postMessage({ type: 'logout', at: Date.now() });
    channel.close();
  } catch {
    /* ignore */
  }
}

/**
 * Determine whether an auth failure on the given pathname should redirect to `/`.
 *
 * @param {string} pathname
 * @returns {boolean}
 */
export function shouldRedirectOnAuthFailure(pathname) {
  if (typeof pathname !== 'string' || pathname.length === 0) {
    return false;
  }
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return !PUBLIC_AUTH_PATHS.has(normalized);
}

/**
 * Return the landing-page flash toast notice for a given session exit reason.
 *
 * @param {'expired' | 'other_tab' | 'manual' | string} reason
 * @returns {{ variant: 'warning' | 'info', title: string, message: string } | null}
 */
export function getFlashNoticeForReason(reason) {
  switch (reason) {
    case 'expired':
      return {
        variant: 'warning',
        title: 'Session expired',
        message: 'Please sign in again to continue.',
      };
    case 'other_tab':
      return {
        variant: 'info',
        title: 'Signed out',
        message: 'You were signed out in another tab.',
      };
    case 'manual':
    default:
      return null;
  }
}

/**
 * Clear in-memory session deduplication cache (used on logout or explicit retry).
 */
export function resetClientSessionCache() {
  cachedSessionPromise = null;
  cachedSessionData = null;
  lastVerifiedAt = 0;
  seedEpoch += 1;
  clearApiListCache();
}

function redirectToLandingWithNotice(reason = 'expired') {
  resetClientSessionCache();
  lastVerifiedAt = 0;
  if (typeof window === 'undefined') return;
  const pathname = window.location?.pathname || '';
  if (!shouldRedirectOnAuthFailure(pathname) || redirectingToHome) {
    return;
  }
  redirectingToHome = true;
  const notice = getFlashNoticeForReason(reason);
  if (notice) {
    enqueueFlashToast(notice);
  }
  window.location.replace('/');
}

if (typeof window !== 'undefined') {
  setUnauthorizedHandler(() => {
    redirectToLandingWithNotice('expired');
  });
}

async function fetchSessionOnce(forceRefresh = false) {
  const isBrowser = typeof window !== 'undefined';
  if (isBrowser && !forceRefresh && cachedSessionData) {
    return cachedSessionData;
  }
  if (isBrowser && !forceRefresh && cachedSessionPromise) {
    return cachedSessionPromise;
  }

  const promise = apiFetch('/api/v1/auth/session', { cache: 'no-store' })
    .then((payload) => {
      const data = payload?.data ?? null;
      if (isBrowser) {
        cachedSessionData = data;
        if (data) {
          lastVerifiedAt = Date.now();
          redirectingToHome = false;
        }
      }
      return data;
    })
    .finally(() => {
      if (isBrowser) {
        cachedSessionPromise = null;
      }
    });

  if (isBrowser) {
    cachedSessionPromise = promise;
  }
  return promise;
}

/**
 * Non-throwing probe for an active authenticated session (`GET /api/v1/auth/session`).
 * Returns the session payload when signed in, or `null` when unauthenticated or unavailable.
 *
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function probeActiveSession() {
  try {
    return await fetchSessionOnce(true);
  } catch {
    resetClientSessionCache();
    return null;
  }
}

/**
 * Switch the authenticated caller's active portal on the server (`POST /api/v1/auth/session/portal`)
 * and synchronize the client session cache.
 *
 * @param {string} portalKey
 */
export async function switchClientSessionPortal(portalKey) {
  const payload = await apiFetch('/api/v1/auth/session/portal', {
    method: 'POST',
    body: JSON.stringify({ portal: portalKey }),
  });
  const nextSession = payload?.data ?? null;
  if (typeof window !== 'undefined') {
    cachedSessionData = nextSession;
    cachedSessionPromise = null;
    if (nextSession) {
      lastVerifiedAt = Date.now();
      redirectingToHome = false;
    } else {
      lastVerifiedAt = 0;
      seedEpoch += 1;
    }
  }
  return nextSession;
}

/**
 * Client-side session hydration hook backed by `GET /api/v1/auth/session`,
 * `POST /api/v1/auth/session/portal`, and `POST /api/v1/auth/logout`.
 *
 * Note: Server-side RBAC on every `/api/v1/*` route remains authoritative.
 *
 * @param {{ redirectOnUnauthenticated?: boolean, portalKey?: string | null }} [options]
 */
export function useSession(options = {}) {
  const { redirectOnUnauthenticated = true } = options;
  const seededSession = useSessionSeed();
  const isBrowser = typeof window !== 'undefined';
  const [initialSeedEpoch] = useState(() => (isBrowser ? seedEpoch : 0));
  const hasValidSeed = Boolean(
    seededSession && (!isBrowser || (!redirectingToHome && seedEpoch === initialSeedEpoch))
  );
  const initialCache = isBrowser
    ? cachedSessionData ?? (hasValidSeed ? seededSession : null)
    : seededSession ?? null;
  const [sessionData, setSessionData] = useState(initialCache);
  const [loading, setLoading] = useState(!initialCache);
  const [switchingPortal, setSwitchingPortal] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const applySessionResult = useCallback(
    (data) => {
      if (!data) {
        setSessionData(null);
        const pathname = typeof window !== 'undefined' ? window.location?.pathname || '' : '';
        if (redirectOnUnauthenticated && shouldRedirectOnAuthFailure(pathname)) {
          setErrorMsg('');
          setLoading(true);
          redirectToLandingWithNotice('expired');
          return;
        }
        setErrorMsg('Your session has expired or you are not signed in.');
        setLoading(false);
        return;
      }
      redirectingToHome = false;
      setSessionData(data);
      setErrorMsg('');
      setLoading(false);
    },
    [redirectOnUnauthenticated]
  );

  const applySessionError = useCallback(
    (err) => {
      resetClientSessionCache();
      setSessionData(null);
      if (err?.status === 401) {
        const pathname = typeof window !== 'undefined' ? window.location?.pathname || '' : '';
        if (redirectOnUnauthenticated && shouldRedirectOnAuthFailure(pathname)) {
          setErrorMsg('');
          setLoading(true);
          redirectToLandingWithNotice('expired');
          return;
        }
        setErrorMsg('Your session has expired or you are not signed in.');
      } else {
        setErrorMsg(err?.message || 'Unable to verify session. Please try again.');
      }
      setLoading(false);
    },
    [redirectOnUnauthenticated]
  );

  useEffect(() => {
    const seedIsActive = Boolean(
      seededSession && !redirectingToHome && seedEpoch === initialSeedEpoch
    );
    if (seedIsActive) {
      if (!cachedSessionData) {
        cachedSessionData = seededSession;
        lastVerifiedAt = Date.now();
      }
      return undefined;
    }

    let cancelled = false;
    fetchSessionOnce(false).then(
      (data) => {
        if (!cancelled) applySessionResult(data);
      },
      (err) => {
        if (!cancelled) applySessionError(err);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [applySessionError, applySessionResult, initialSeedEpoch, seededSession]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
    let cancelled = false;
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || redirectingToHome) return;
      const pathname = window.location?.pathname || '';
      if (!redirectOnUnauthenticated || !shouldRedirectOnAuthFailure(pathname)) return;
      if (Date.now() - lastVerifiedAt <= IDLE_RECHECK_MS) return;

      fetchSessionOnce(true).then(
        (data) => {
          if (cancelled) return;
          if (!data) {
            redirectToLandingWithNotice('expired');
          }
        },
        (err) => {
          if (cancelled) return;
          if (err?.status === 401) {
            redirectToLandingWithNotice('expired');
          }
          // Ignore transient non-401 network/5xx errors on idle recheck.
        }
      );
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [redirectOnUnauthenticated]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return undefined;
    let channel;
    try {
      channel = new BroadcastChannel(LOGOUT_CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event?.data?.type === 'logout') {
          const hadActiveSession = Boolean(cachedSessionData);
          const pathname = window.location?.pathname || '';
          if ((redirectOnUnauthenticated || hadActiveSession) && shouldRedirectOnAuthFailure(pathname)) {
            setSessionData(null);
            setErrorMsg('');
            setLoading(true);
            redirectToLandingWithNotice('other_tab');
          } else {
            resetClientSessionCache();
            setSessionData(null);
          }
        }
      };
    } catch {
      return undefined;
    }
    return () => {
      channel.close();
    };
  }, [redirectOnUnauthenticated]);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setErrorMsg('');
    fetchSessionOnce(true).then(applySessionResult, applySessionError);
  }, [applySessionError, applySessionResult]);

  const handleLogout = useCallback(async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // Proceed with local cleanup and home redirect even if session was already expired.
    } finally {
      resetClientSessionCache();
      lastVerifiedAt = 0;
      broadcastLogout();
      setSessionData(null);
      redirectingToHome = true;
      if (typeof window !== 'undefined') {
        window.location.replace('/');
      }
    }
  }, []);

  const switchPortal = useCallback(async (nextPortalKey) => {
    setSwitchingPortal(true);
    setErrorMsg('');
    try {
      const updatedSession = await switchClientSessionPortal(nextPortalKey);
      setSessionData(updatedSession);
      return updatedSession;
    } finally {
      setSwitchingPortal(false);
    }
  }, []);

  return {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  };
}
