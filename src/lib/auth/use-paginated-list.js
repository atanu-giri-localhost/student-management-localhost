'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '@/lib/http/api-client';

export const MAX_TABLE_PAGE_SIZE = 25;

const INITIAL_LIST_STATE = {
  loadedBasePath: null,
  settledRequestKey: null,
  data: [],
  total: 0,
  meta: null,
  isFetching: false,
  errorMsg: '',
};

/**
 * Derive initial-load vs background-refresh loading flags for list hooks.
 *
 * @param {{
 *   isFetching: boolean,
 *   hasLoaded: boolean,
 *   itemCount: number,
 *   keepPreviousData?: boolean,
 * }} params
 * @returns {{ loading: boolean, isRefreshing: boolean, isFetching: boolean }}
 */
export function resolveListLoadingState({
  isFetching,
  hasLoaded,
  itemCount,
  keepPreviousData = true,
}) {
  const fetching = Boolean(isFetching);
  const canKeep = Boolean(keepPreviousData && hasLoaded && itemCount > 0);
  return {
    loading: fetching && !canKeep,
    isRefreshing: fetching && canKeep,
    isFetching: fetching,
  };
}

/**
 * Fetch a paginated `/api/v1/*` list endpoint with page + optional debounced
 * search and extra filters. Complements `useApiList` for large directories.
 *
 * Keeps previously loaded rows visible while refetching the same `basePath`
 * (stale-while-revalidate) unless `keepPreviousData` is set to `false`.
 *
 * @param {string | null} basePath e.g. '/api/v1/students'
 * @param {{
 *   search?: boolean,
 *   pageSize?: number,
 *   filters?: Record<string, string | number | boolean | undefined | null>,
 *   debounceMs?: number,
 *   keepPreviousData?: boolean,
 * }} [options]
 */
export function usePaginatedList(basePath, options = {}) {
  const {
    search: enableSearch = false,
    pageSize: rawPageSize = MAX_TABLE_PAGE_SIZE,
    filters = {},
    debounceMs = 300,
    keepPreviousData = true,
  } = options;

  const pageSize = Math.min(
    Math.max(1, Math.trunc(Number(rawPageSize) || MAX_TABLE_PAGE_SIZE)),
    MAX_TABLE_PAGE_SIZE
  );

  const filterKey = JSON.stringify(filters);

  const [pageState, setPageState] = useState(() => ({ filterKey, page: 1 }));
  const effectivePage = pageState.filterKey === filterKey ? pageState.page : 1;

  const setPage = useCallback(
    (next) => {
      setPageState((prev) => {
        const currentPage = prev.filterKey === filterKey ? prev.page : 1;
        const resolved = typeof next === 'function' ? next(currentPage) : next;
        return { filterKey, page: resolved };
      });
    },
    [filterKey]
  );

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [state, setState] = useState(() => ({
    ...INITIAL_LIST_STATE,
    isFetching: Boolean(basePath),
  }));
  const [tick, setTick] = useState(0);

  const keepPreviousDataRef = useRef(keepPreviousData);
  useEffect(() => {
    keepPreviousDataRef.current = keepPreviousData;
  }, [keepPreviousData]);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!enableSearch) return undefined;
    const id = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPageState((prev) => (prev.page === 1 ? prev : { ...prev, page: 1 }));
    }, debounceMs);
    return () => clearTimeout(id);
  }, [searchInput, enableSearch, debounceMs]);

  useEffect(() => {
    setPageState((prev) =>
      prev.filterKey === filterKey && prev.page === 1 ? prev : { filterKey, page: 1 }
    );
  }, [filterKey]);

  const url = useMemo(() => {
    if (!basePath) return null;
    const params = new URLSearchParams();
    params.set('page', String(effectivePage));
    params.set('pageSize', String(pageSize));
    if (enableSearch && debouncedSearch) params.set('search', debouncedSearch);
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null && value !== '') {
        params.set(key, String(value));
      }
    }
    return `${basePath}?${params.toString()}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basePath, effectivePage, pageSize, enableSearch, debouncedSearch, filterKey]);

  const requestKey = url ? `${url}#${tick}` : null;

  useEffect(() => {
    if (!url) {
      setState((prev) =>
        prev.loadedBasePath === null &&
        prev.settledRequestKey === null &&
        prev.data.length === 0 &&
        prev.total === 0 &&
        prev.meta === null &&
        !prev.isFetching &&
        prev.errorMsg === ''
          ? prev
          : INITIAL_LIST_STATE
      );
      return undefined;
    }

    const controller = new AbortController();
    setState((prev) => {
      if (keepPreviousDataRef.current && prev.loadedBasePath === basePath) {
        return { ...prev, isFetching: true, errorMsg: '' };
      }
      return { ...INITIAL_LIST_STATE, isFetching: true };
    });

    apiFetch(url, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setState({
          loadedBasePath: basePath,
          settledRequestKey: requestKey,
          data: Array.isArray(res.data) ? res.data : [],
          total: res.pagination?.total ?? 0,
          meta: res.meta ?? null,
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
              prev.loadedBasePath === basePath &&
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
            ...INITIAL_LIST_STATE,
            settledRequestKey: requestKey,
            errorMsg: nextError,
          };
        });
      });

    return () => {
      controller.abort();
    };
  }, [url, basePath, requestKey, tick]);

  const hasLoaded = Boolean(basePath && state.loadedBasePath === basePath);
  const rawIsFetching =
    Boolean(url) && (state.isFetching || state.settledRequestKey !== requestKey);
  const hideStaleOnFetch = Boolean(rawIsFetching && !keepPreviousData);
  const data = hasLoaded && !hideStaleOnFetch ? state.data : [];
  const total = hasLoaded && !hideStaleOnFetch ? state.total : 0;
  const meta = hasLoaded && !hideStaleOnFetch ? state.meta : null;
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

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return {
    data,
    total,
    meta,
    totalPages,
    page: effectivePage,
    setPage,
    pageSize,
    loading,
    isRefreshing,
    isFetching,
    hasLoaded,
    errorMsg,
    reload,
    searchInput: enableSearch ? searchInput : '',
    setSearchInput,
  };
}