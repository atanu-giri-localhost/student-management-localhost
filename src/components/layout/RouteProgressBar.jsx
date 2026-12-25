'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

const SHOW_DELAY_MS = 60;
const SAFETY_TIMEOUT_MS = 5000;
const IGNORED_PROTOCOL_PATTERN = /^(?:mailto:|tel:|javascript:)/i;

/**
 * Determine whether a click event triggers a same-origin navigation to a
 * different pathname.
 *
 * @param {MouseEvent} event
 * @returns {boolean}
 */
function shouldStartProgressForClick(event) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return false;
  }

  const target = event.target;
  if (!(target instanceof Element)) return false;

  const anchor = target.closest('a[href]');
  if (!anchor) return false;
  if (anchor.hasAttribute('download')) return false;

  const targetAttr = anchor.getAttribute('target');
  if (targetAttr && targetAttr.toLowerCase() !== '_self') return false;

  const rawHref = anchor.getAttribute('href')?.trim() ?? '';
  if (!rawHref || rawHref.startsWith('#') || IGNORED_PROTOCOL_PATTERN.test(rawHref)) {
    return false;
  }

  let resolvedUrl;
  try {
    resolvedUrl = new URL(rawHref, window.location.href);
  } catch {
    return false;
  }

  if (resolvedUrl.origin !== window.location.origin) return false;
  if (resolvedUrl.pathname === window.location.pathname) return false;

  return true;
}

/**
 * Thin top progress indicator for internal route transitions.
 * Avoids `next/navigation` so `PortalShell` stays safe for SSR unit renders
 * without an App Router provider.
 *
 * @param {{ activePath?: string }} props
 */
export function RouteProgressBar({ activePath = '' }) {
  const basePath = String(activePath || '').split('?')[0];
  const [visible, setVisible] = useState(false);
  const [prevBasePath, setPrevBasePath] = useState(basePath);
  const showTimerRef = useRef(null);
  const safetyTimerRef = useRef(null);

  if (prevBasePath !== basePath) {
    setPrevBasePath(basePath);
    if (visible) {
      setVisible(false);
    }
  }

  const clearTimers = useCallback(() => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearTimers();
  }, [basePath, clearTimers]);

  useEffect(() => {
    function handleClick(event) {
      if (!shouldStartProgressForClick(event)) return;

      clearTimers();
      showTimerRef.current = window.setTimeout(() => {
        showTimerRef.current = null;
        setVisible(true);
      }, SHOW_DELAY_MS);
      safetyTimerRef.current = window.setTimeout(() => {
        safetyTimerRef.current = null;
        setVisible(false);
      }, SAFETY_TIMEOUT_MS);
    }

    function handlePopState() {
      clearTimers();
      setVisible(false);
    }

    document.addEventListener('click', handleClick, true);
    window.addEventListener('popstate', handlePopState);

    return () => {
      document.removeEventListener('click', handleClick, true);
      window.removeEventListener('popstate', handlePopState);
      clearTimers();
    };
  }, [clearTimers]);

  return (
    <div
      aria-hidden="true"
      className={cn(
        'sms-refresh-bar pointer-events-none fixed inset-x-0 top-0 z-60 h-[2.5px] transition-opacity duration-200 print:hidden',
        visible ? 'opacity-100' : 'opacity-0'
      )}
    />
  );
}
