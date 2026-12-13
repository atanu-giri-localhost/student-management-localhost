import { requireRole } from '@/lib/auth/session';
import { jsonError } from '@/lib/http/response';

function getEffectiveRoles(session) {
  if (session?.activeRole) {
    return [session.activeRole];
  }
  return Array.isArray(session?.roles) ? session.roles : [];
}

/**
 * Check whether an authenticated session holds an effective Admin role (`SUPER_ADMIN` or `COACHING_ADMIN`).
 *
 * @param {{ roles?: string[], activeRole?: string | null }} session
 * @returns {boolean}
 */
export function isAdminSession(session) {
  const roles = getEffectiveRoles(session);
  return roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');
}

/**
 * Restrict parent profile administration and parent-student linking to `SUPER_ADMIN` and `COACHING_ADMIN`.
 */
export function assertCanManageParents(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN', 'COACHING_ADMIN'], requestId);
}

/**
 * Restrict destructive parent profile deletion (`DELETE /api/v1/parents/[id]`) to `SUPER_ADMIN` (`OD-01`).
 */
export function assertCanDeleteParents(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN'], requestId);
}

/**
 * Allow `SUPER_ADMIN` / `COACHING_ADMIN`, or a `PARENT` reading their own `parentProfileId`.
 */
export function assertCanReadParentProfile(session, parentProfileId, requestId) {
  const roles = getEffectiveRoles(session);
  if (roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN')) {
    return null;
  }
  if (roles.includes('PARENT') && session?.profiles?.parentProfileId === parentProfileId) {
    return null;
  }
  return jsonError('FORBIDDEN', 'You do not have permission to access this parent profile.', {
    status: 403,
    requestId,
  });
}

/**
 * Require an authenticated `PARENT` with a resolved `parentProfileId`.
 */
export function assertIsAuthenticatedParent(session, requestId) {
  const roles = getEffectiveRoles(session);
  if (!roles.includes('PARENT') || !session?.profiles?.parentProfileId) {
    return jsonError('FORBIDDEN', 'Parent profile access is required.', {
      status: 403,
      requestId,
    });
  }
  return null;
}
