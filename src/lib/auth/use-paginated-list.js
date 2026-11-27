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

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [data, setData] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(Boolean(basePath));
  const [errorMsg, setErrorMsg] = useState('');
  const [tick, setTick] = useState(0);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  const filterKey = JSON.stringify(filters);

  useEffect(() => {
    if (!enableSearch) return undefined;
    const id = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, debounceMs);
    return () => clearTimeout(id);
  }, [searchInput, enableSearch, debounceMs]);

  useEffect(() => {
    setPage(1);
  }, [filterKey]);

  const url = useMemo(() => {
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('pageSize', String(pageSize));
    if (enableSearch && debouncedSearch) params.set('search', debouncedSearch);
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null && value !== '') {
        params.set(key, String(value));
      }
    }
    return `${basePath}?${params.toString()}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basePath, page, pageSize, enableSearch, debouncedSearch, filterKey]);

  useEffect(() => {
    if (!basePath) {
      setData([]);
      setTotal(0);
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setErrorMsg('');

    apiFetch(url)
      .then((res) => {
        if (cancelled) return;
        setData(Array.isArray(res.data) ? res.data : []);
        setTotal(res.pagination?.total ?? 0);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err?.message || 'Unable to load data.');
        setData([]);
        setTotal(0);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [basePath, url, tick]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return {
    data,
    total,
    totalPages,
    page,
    setPage,
    pageSize,
    loading,
    errorMsg,
    reload,
    searchInput: enableSearch ? searchInput : '',
    setSearchInput,
  };
}