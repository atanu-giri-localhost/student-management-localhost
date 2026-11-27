import { requireRole } from '@/lib/auth/session';

/**
 * Reports aggregate cross-domain operational data and are restricted to
 * administrative roles (`SUPER_ADMIN`, `COACHING_ADMIN`).
 *
 * @param {{ roles?: string[] }} session
 * @param {string} requestId
 * @returns {Response | null}
 */
export function assertCanViewReports(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN', 'COACHING_ADMIN'], requestId);
}