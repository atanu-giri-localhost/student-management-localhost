'use client';

import { createContext, useContext } from 'react';

const SessionSeedContext = createContext(null);

/**
 * Provide a server-fetched initial session payload to client descendants
 * without importing `next/navigation`, so SSR tests can render it standalone.
 *
 * @param {{
 *   initialSession?: Record<string, unknown> | null,
 *   children: import('react').ReactNode,
 * }} props
 */
export function SessionSeedProvider({ initialSession = null, children }) {
  return (
    <SessionSeedContext.Provider value={initialSession ?? null}>
      {children}
    </SessionSeedContext.Provider>
  );
}

/**
 * Read the server-seeded initial session payload, or `null` when unavailable
 * or when rendered outside a `SessionSeedProvider`.
 *
 * @returns {Record<string, unknown> | null}
 */
export function useSessionSeed() {
  return useContext(SessionSeedContext) ?? null;
}
