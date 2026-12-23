import { requireRole } from '@/lib/auth/session';
import { jsonError } from '@/lib/http/response';

const ADMIN_ROLES = ['SUPER_ADMIN', 'COACHING_ADMIN'];

const ROLE_TO_NOTICE_AUDIENCE = Object.freeze({
  TEACHER: 'TEACHERS',
  PARENT: 'PARENTS',
  STUDENT: 'STUDENTS',
});

/**
 * Resolve effective roles honoring `session.activeRole` (never `roles[0]`).
 * Fails closed (`[]`) if `activeRole` is not present in `assignedRoles`.
 *
 * @param {{ activeRole?: string | null, assignedRoles?: string[], roles?: string[] } | null | undefined} session
 * @returns {string[]}
 */
export function getEffectiveRoles(session) {
  if (session?.activeRole) {
    if (
      Array.isArray(session.assignedRoles) &&
      !session.assignedRoles.includes(session.activeRole)
    ) {
      return [];
    }
    return [session.activeRole];
  }
  return Array.isArray(session?.roles) ? session.roles : [];
}

/**
 * Return whether the caller's effective role grants notice administration access.
 *
 * @param {{ activeRole?: string | null, assignedRoles?: string[], roles?: string[] } | null | undefined} session
 * @returns {boolean}
 */
export function isNoticeAdmin(session) {
  const roles = getEffectiveRoles(session);
  return roles.some((role) => ADMIN_ROLES.includes(role));
}

/**
 * Restrict notice creation, editing, and deletion strictly to `SUPER_ADMIN` and `COACHING_ADMIN`.
 *
 * @param {{ activeRole?: string | null, assignedRoles?: string[], roles: string[] }} session
 * @param {string} [requestId]
 * @returns {Response | null}
 */
export function assertCanManageNotices(session, requestId) {
  return requireRole(session, ADMIN_ROLES, requestId);
}

/**
 * Resolve the server-enforced read scope for notices based on `getEffectiveRoles(session)`:
 * - `SUPER_ADMIN` / `COACHING_ADMIN`: unrestricted (`isAdmin: true`)
 * - `TEACHER`: `PUBLISHED`, unexpired, `audience IN ('ALL', 'TEACHERS')`
 * - `PARENT`: `PUBLISHED`, unexpired, `audience IN ('ALL', 'PARENTS')`
 * - `STUDENT`: `PUBLISHED`, unexpired, `audience IN ('ALL', 'STUDENTS')`, AND `category != 'FEE'`
 * - Anything else: `allowed: false`
 *
 * @param {{ activeRole?: string | null, assignedRoles?: string[], roles?: string[] } | null | undefined} session
 * @returns {
 *   | { allowed: false }
 *   | { allowed: true, isAdmin: true, allowedAudiences: null, excludeFeeCategory: false }
 *   | { allowed: true, isAdmin: false, allowedAudiences: string[], excludeFeeCategory: boolean }
 * }
 */
export function resolveNoticeReadScope(session) {
  const roles = getEffectiveRoles(session);
  if (roles.length === 0) {
    return { allowed: false };
  }

  if (roles.some((role) => ADMIN_ROLES.includes(role))) {
    return {
      allowed: true,
      isAdmin: true,
      allowedAudiences: null,
      excludeFeeCategory: false,
    };
  }

  const audienceSet = new Set();
  for (const role of roles) {
    const mapped = ROLE_TO_NOTICE_AUDIENCE[role];
    if (mapped) {
      audienceSet.add(mapped);
    }
  }

  if (audienceSet.size === 0) {
    return { allowed: false };
  }

  return {
    allowed: true,
    isAdmin: false,
    allowedAudiences: ['ALL', ...audienceSet],
    excludeFeeCategory: roles.includes('STUDENT'),
  };
}

/**
 * Ensure the caller holds a recognized role permitted to read notices.
 *
 * @param {{ activeRole?: string | null, assignedRoles?: string[], roles?: string[] }} session
 * @param {string} [requestId]
 * @returns {Response | null}
 */
export function assertCanReadNotices(session, requestId) {
  const scope = resolveNoticeReadScope(session);
  if (!scope.allowed) {
    return jsonError('FORBIDDEN', 'You do not have permission to view notices.', {
      status: 403,
      requestId,
    });
  }
  return null;
}
