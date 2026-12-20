'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, setUnauthorizedHandler } from '@/lib/http/api-client';

let cachedSessionPromise = null;
let cachedSessionData = null;
let redirectingToLogin = false;

const LOGOUT_CHANNEL_NAME = 'sms-auth-logout';
const PUBLIC_AUTH_PATHS = new Set(['/', '/login', '/verify-otp']);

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

function buildLoginRedirectPath(portalKey) {
  if (typeof portalKey === 'string' && portalKey.trim().length > 0) {
    return `/login?portal=${encodeURIComponent(portalKey.trim())}`;
  }
  return '/login';
}

/**
 * Clear in-memory session deduplication cache (used on logout or explicit retry).
 */
export function resetClientSessionCache() {
  cachedSessionPromise = null;
  cachedSessionData = null;
}

if (typeof window !== 'undefined') {
  setUnauthorizedHandler(() => {
    resetClientSessionCache();
    const pathname = window.location?.pathname || '';
    if (PUBLIC_AUTH_PATHS.has(pathname) || redirectingToLogin) {
      return;
    }
    redirectingToLogin = true;
    window.location.assign('/login');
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
          redirectingToLogin = false;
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
      redirectingToLogin = false;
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
  const { redirectOnUnauthenticated = false, portalKey = null } = options;
  const router = useRouter();
  const initialCache = typeof window !== 'undefined' ? cachedSessionData : null;
  const [sessionData, setSessionData] = useState(initialCache);
  const [loading, setLoading] = useState(!initialCache);
  const [switchingPortal, setSwitchingPortal] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loginRedirectPath = buildLoginRedirectPath(portalKey);

  const applySessionResult = useCallback(
    (data) => {
      if (!data) {
        setSessionData(null);
        setErrorMsg('Your session has expired or you are not signed in.');
        setLoading(false);
        if (redirectOnUnauthenticated) {
          router.replace(loginRedirectPath);
        }
        return;
      }
      redirectingToLogin = false;
      setSessionData(data);
      setErrorMsg('');
      setLoading(false);
    },
    [loginRedirectPath, redirectOnUnauthenticated, router]
  );

  const applySessionError = useCallback(
    (err) => {
      resetClientSessionCache();
      setSessionData(null);
      if (err?.status === 401) {
        setErrorMsg('Your session has expired or you are not signed in.');
        if (redirectOnUnauthenticated) {
          router.replace(loginRedirectPath);
        }
      } else {
        setErrorMsg(err?.message || 'Unable to verify session. Please try again.');
      }
      setLoading(false);
    },
    [loginRedirectPath, redirectOnUnauthenticated, router]
  );

  useEffect(() => {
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
  }, [applySessionError, applySessionResult]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return undefined;
    let channel;
    try {
      channel = new BroadcastChannel(LOGOUT_CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event?.data?.type === 'logout') {
          const hadActiveSession = Boolean(cachedSessionData);
          resetClientSessionCache();
          setSessionData(null);
          if (redirectOnUnauthenticated || hadActiveSession) {
            setErrorMsg('You were signed out in another tab.');
            router.replace(loginRedirectPath);
          }
        }
      };
    } catch {
      return undefined;
    }
    return () => {
      channel.close();
    };
  }, [loginRedirectPath, redirectOnUnauthenticated, router]);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setErrorMsg('');
    fetchSessionOnce(true).then(applySessionResult, applySessionError);
  }, [applySessionError, applySessionResult]);

  const handleLogout = useCallback(async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // Proceed with local cleanup and login redirect even if session was already expired.
    } finally {
      resetClientSessionCache();
      broadcastLogout();
      setSessionData(null);
      router.replace(loginRedirectPath);
    }
  }, [loginRedirectPath, router]);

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
