import { requireRole } from '@/lib/auth/session';

/**
 * Allow both `SUPER_ADMIN` and `COACHING_ADMIN` to read institute settings
 * and non-secret runtime diagnostics.
 *
 * @param {{ roles: string[], activeRole?: string | null }} session
 * @param {string} [requestId]
 * @returns {Response | null}
 */
export function assertCanReadSettings(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN', 'COACHING_ADMIN'], requestId);
}

/**
 * Restrict institute settings mutations strictly to `SUPER_ADMIN` (`OD-01`).
 *
 * @param {{ roles: string[], activeRole?: string | null }} session
 * @param {string} [requestId]
 * @returns {Response | null}
 */
export function assertCanUpdateSettings(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN'], requestId);
}
