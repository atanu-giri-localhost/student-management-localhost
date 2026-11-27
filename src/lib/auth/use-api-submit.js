'use client';

import { useCallback, useState } from 'react';
import { apiFetch } from '@/lib/http/api-client';

/**
 * POST/PUT/PATCH/DELETE helper with loading + error state for forms.
 *
 * @param {string} method
 * @returns {{ submit: (url: string, body?: unknown) => Promise<unknown>, loading: boolean, errorMsg: string, reset: () => void }}
 */
export function useApiSubmit(method = 'POST') {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const reset = useCallback(() => setErrorMsg(''), []);

  const submit = useCallback(
    async (url, body) => {
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await apiFetch(url, { method, body });
        return res;
      } catch (err) {
        setErrorMsg(err?.message || 'Request failed.');
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [method]
  );

  return { submit, loading, errorMsg, reset };
}