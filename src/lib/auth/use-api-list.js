'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/http/api-client';
import { resolveListLoadingState } from '@/lib/auth/use-paginated-list';

export const DEFAULT_CATALOG_TTL_MS = 60_000;
const MAX_API_LIST_CACHE_ENTRIES = 50;
const CACHEABLE_CATALOG_PATHS = new Set([
  '/api/v1/classes',
  '/api/v1/academic-sessions',
  '/api/v1/subjects',
  '/api/v1/grading-scales',
]);

const apiListCache = new Map();

/**
 * Determine whether a URL path qualifies for the default in-memory catalog TTL cache.
 *
 * @param {string | null | undefined} url
 * @returns {boolean}
 */
export function isCacheableCatalogUrl(url) {
  if (typeof url !== 'string' || url.length === 0) return false;
  const path = url.split('?')[0];
  return CACHEABLE_CATALOG_PATHS.has(path);
}

/**
 * Clear all cached entries from the in-memory `useApiList` catalog cache.
 */
export function clearApiListCache() {
  apiListCache.clear();
}

function readFreshCacheEntry(cacheKey, ttlMs) {
  if (typeof window === 'undefined' || !cacheKey || !(ttlMs > 0)) return null;
  const entry = apiListCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt >= ttlMs) {
    apiListCache.delete(cacheKey);
    return null;
  }
  return entry;
}

function writeCacheEntry(cacheKey, data, total) {
  if (typeof window === 'undefined' || !cacheKey) return;
  if (apiListCache.has(cacheKey)) {
    apiListCache.delete(cacheKey);
  } else if (apiListCache.size >= MAX_API_LIST_CACHE_ENTRIES) {
    const oldestKey = apiListCache.keys().next().value;
    if (oldestKey !== undefined) {
      apiListCache.delete(oldestKey);
    }
  }
  apiListCache.set(cacheKey, { data, total, cachedAt: Date.now() });
}

const INITIAL_API_LIST_STATE = {
  loadedEndpointKey: null,
  settledRequestKey: null,
  data: [],
  total: 0,
  isFetching: false,
  errorMsg: '',
};

/**
 * Fetch a paginated `/api/v1/*` list endpoint with loading/error/empty state.
 *
 * Keeps previously loaded rows visible during same-endpoint query changes or
 * `reload()` (stale-while-revalidate) unless `keepPreviousData` is `false`.
 *
 * @template T
 * @param {string | null} url
 * @param {{ keepPreviousData?: boolean, ttlMs?: number }} [options]
 * @returns {{
 *   data: T[],
 *   loading: boolean,
 *   isRefreshing: boolean,
 *   isFetching: boolean,
 *   errorMsg: string,
 *   total: number,
 *   reload: () => void,
 * }}
 */
export function useApiList(url, options = {}) {
  const { keepPreviousData = true, ttlMs } = options;
  const resolvedTtlMs =
    ttlMs !== undefined
      ? Number.isFinite(ttlMs) && ttlMs > 0
        ? ttlMs
        : 0
      : isCacheableCatalogUrl(url)
        ? DEFAULT_CATALOG_TTL_MS
        : 0;

  const endpointKey = url ? String(url).split('?')[0] : null;
  const [tick, setTick] = useState(0);
  const requestKey = url ? `${url}#${tick}` : null;

  const [state, setState] = useState(() => {
    const cached = url ? readFreshCacheEntry(url, resolvedTtlMs) : null;
    if (cached) {
      return {
        loadedEndpointKey: endpointKey,
        settledRequestKey: `${url}#0`,
        data: cached.data,
        total: cached.total,
        isFetching: false,
        errorMsg: '',
      };
    }
    return {
      ...INITIAL_API_LIST_STATE,
      isFetching: Boolean(url),
    };
  });

  const keepPreviousDataRef = useRef(keepPreviousData);
  useEffect(() => {
    keepPreviousDataRef.current = keepPreviousData;
  }, [keepPreviousData]);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!url) {
      setState((prev) =>
        prev.loadedEndpointKey === null &&
        prev.settledRequestKey === null &&
        prev.data.length === 0 &&
        prev.total === 0 &&
        !prev.isFetching &&
        prev.errorMsg === ''
          ? prev
          : INITIAL_API_LIST_STATE
      );
      return undefined;
    }

    if (tick === 0 && resolvedTtlMs > 0) {
      const cached = readFreshCacheEntry(url, resolvedTtlMs);
      if (cached) {
        setState((prev) => {
          if (
            prev.loadedEndpointKey === endpointKey &&
            prev.settledRequestKey === requestKey &&
            !prev.isFetching &&
            prev.errorMsg === ''
          ) {
            return prev;
          }
          return {
            loadedEndpointKey: endpointKey,
            settledRequestKey: requestKey,
            data: cached.data,
            total: cached.total,
            isFetching: false,
            errorMsg: '',
          };
        });
        return undefined;
      }
    }

    const controller = new AbortController();
    setState((prev) => {
      if (keepPreviousDataRef.current && prev.loadedEndpointKey === endpointKey) {
        return { ...prev, isFetching: true, errorMsg: '' };
      }
      return { ...INITIAL_API_LIST_STATE, isFetching: true };
    });

    apiFetch(url, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const nextData = Array.isArray(res.data) ? res.data : [];
        const nextTotal = res.pagination?.total ?? 0;
        if (resolvedTtlMs > 0) {
          writeCacheEntry(url, nextData, nextTotal);
        }
        setState({
          loadedEndpointKey: endpointKey,
          settledRequestKey: requestKey,
          data: nextData,
          total: nextTotal,
          isFetching: false,
          errorMsg: '',
        });
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        const nextError = err?.status !== 401 ? err?.message || 'Unable to load data.' : '';
        setState((prev) => {
          const canPreserve = Boolean(
            keepPreviousDataRef.current &&
              prev.loadedEndpointKey === endpointKey &&
              prev.data.length > 0 &&
              err?.status !== 401
          );
          if (canPreserve) {
            return {
              ...prev,
              settledRequestKey: requestKey,
              isFetching: false,
              errorMsg: nextError,
            };
          }
          return {
            ...INITIAL_API_LIST_STATE,
            settledRequestKey: requestKey,
            errorMsg: nextError,
          };
        });
      });

    return () => {
      controller.abort();
    };
  }, [url, endpointKey, requestKey, tick, resolvedTtlMs]);

  const hasLoaded = Boolean(endpointKey && state.loadedEndpointKey === endpointKey);
  const rawIsFetching =
    Boolean(url) && (state.isFetching || state.settledRequestKey !== requestKey);
  const hideStaleOnFetch = Boolean(rawIsFetching && !keepPreviousData);
  const data = hasLoaded && !hideStaleOnFetch ? state.data : [];
  const total = hasLoaded && !hideStaleOnFetch ? state.total : 0;
  const errorMsg =
    Boolean(url) &&
    (state.settledRequestKey === requestKey || (hasLoaded && !rawIsFetching))
      ? state.errorMsg
      : '';

  const { loading, isRefreshing, isFetching } = resolveListLoadingState({
    isFetching: rawIsFetching,
    hasLoaded,
    itemCount: data.length,
    keepPreviousData,
  });

  return { data, total, loading, isRefreshing, isFetching, errorMsg, reload };
}