import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/http/api-client';

/**
 * Load the authenticated parent's verified linked children.
 *
 * @param {boolean} enabled Whether the current session is a parent session.
 * @returns {{ children: object[], loading: boolean, errorMsg: string }}
 */
export function useParentChildren(enabled) {
  const [children, setChildren] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await apiFetch('/api/v1/parents/my-children');
        if (!cancelled) setChildren(Array.isArray(res?.data) ? res.data : []);
      } catch (err) {
        if (!cancelled) setErrorMsg(err?.message || 'Unable to load linked children.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { children, loading, errorMsg };
}

/**
 * Resolve the stable identifier for a child record across API shapes.
 *
 * @param {object} child
 * @returns {string}
 */
export function childId(child) {
  return child?.studentId || child?.id || '';
}

/**
 * Resolve a display name for a child record.
 *
 * @param {object} child
 * @returns {string}
 */
export function childName(child) {
  return child?.fullName || child?.studentName || child?.studentId || 'Child';
}