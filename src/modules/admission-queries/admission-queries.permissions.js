import { requireRole } from '@/lib/auth/session';

/**
 * Restrict Admission Query listing, updates, and deletion strictly to `SUPER_ADMIN`.
 *
 * @param {{ roles: string[], assignedRoles?: string[], activeRole?: string | null }} session
 * @param {string} [requestId]
 * @returns {Response | null}
 */
export function assertCanManageAdmissionQueries(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN'], requestId);
}
