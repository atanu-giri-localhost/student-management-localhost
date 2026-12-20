'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/http/api-client';

/**
 * Fetch a paginated `/api/v1/*` list endpoint with page + optional debounced
 * search and extra filters. Complements `useApiList` for large directories.
 *
 * @param {string} basePath e.g. '/api/v1/students'
 * @param {{
 *   search?: boolean,
 *   pageSize?: number,
 *   filters?: Record<string, string | number | boolean | undefined | null>,
 *   debounceMs?: number,
 * }} [options]
 */
export function usePaginatedList(basePath, options = {}) {
  const { search: enableSearch = false, pageSize = 25, filters = {}, debounceMs = 300 } = options;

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
  const [data, setData] = useState([]);
  const [total, setTotal] = useState(0);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(Boolean(basePath));
  const [errorMsg, setErrorMsg] = useState('');
  const [tick, setTick] = useState(0);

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

  useEffect(() => {
    if (!url) {
      setData([]);
      setTotal(0);
      setMeta(null);
      setLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    setLoading(true);
    setErrorMsg('');

    apiFetch(url, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(Array.isArray(res.data) ? res.data : []);
        setTotal(res.pagination?.total ?? 0);
        setMeta(res.meta ?? null);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        if (err?.status !== 401) {
          setErrorMsg(err?.message || 'Unable to load data.');
        }
        setData([]);
        setTotal(0);
        setMeta(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [url, tick]);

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
    errorMsg,
    reload,
    searchInput: enableSearch ? searchInput : '',
    setSearchInput,
  };
}