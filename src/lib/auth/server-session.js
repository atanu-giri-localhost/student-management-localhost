import { cookies } from 'next/headers';
import { hashSessionToken } from '@/lib/auth/crypto';
import { hydrateUserProfiles } from '@/lib/auth/profile-hydration';
import { getSessionCookieName } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, resolveWorkerEnv } from '@/lib/cloudflare/bindings';
import { nowIso } from '@/lib/dates/format';
import { findActiveSessionByTokenHash } from '@/modules/auth/auth.repository';

const MAX_SESSION_TOKEN_LENGTH = 256;

function normalizeBoundedCookieToken(rawValue) {
  if (typeof rawValue !== 'string') {
    return null;
  }
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed.length > MAX_SESSION_TOKEN_LENGTH) {
    return null;
  }

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    decoded = trimmed;
  }

  if (!decoded || decoded.length > MAX_SESSION_TOKEN_LENGTH) {
    return null;
  }
  return decoded;
}

/**
 * Resolve the authenticated session payload on the server for portal layout seeding.
 * Mirrors `requireAuth` and `GET /api/v1/auth/session` response shape without throwing,
 * redirecting, or caching session state in module globals.
 *
 * Returns `null` when the cookie is missing/oversized, the session is expired/invalid,
 * bindings are unavailable, or `next/headers` `cookies()` fails in the current runtime.
 *
 * @returns {Promise<{
 *   user: {
 *     id: string,
 *     phoneNormalized: string,
 *     fullName: string | null,
 *     email: string | null,
 *     isActive: boolean,
 *     mustChangePassword: boolean,
 *   },
 *   activeRole: string | null,
 *   assignedRoles: string[],
 *   roles: string[],
 *   profiles: Record<string, string | null>,
 *   session: {
 *     id: string,
 *     expiresAt: string,
 *   },
 * } | null>}
 */
export async function getServerInitialSession() {
  try {
    const workerEnv = await resolveWorkerEnv();
    const cookieName = getSessionCookieName(workerEnv);
    const cookieStore = await cookies();
    const rawCookieValue = cookieStore?.get?.(cookieName)?.value;
    const rawToken = normalizeBoundedCookieToken(rawCookieValue);
    if (!rawToken) {
      return null;
    }

    const identityDb = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
    const tokenHash = await hashSessionToken(rawToken);
    const identitySession = await findActiveSessionByTokenHash(identityDb, tokenHash, nowIso());
    if (!identitySession) {
      return null;
    }

    const assignedRoles = Array.isArray(identitySession.assignedRoles)
      ? identitySession.assignedRoles
      : Array.isArray(identitySession.roles)
        ? identitySession.roles
        : [];
    const rawActiveRole = identitySession.activeRole ?? null;
    if (rawActiveRole && !assignedRoles.includes(rawActiveRole)) {
      return null;
    }

    const validActiveRole = rawActiveRole;
    const effectiveRoles = validActiveRole ? [validActiveRole] : assignedRoles;

    const profiles =
      (await hydrateUserProfiles(workerEnv, {
        userId: identitySession.userId,
        roles: effectiveRoles,
      })) ?? {};

    const fullName =
      validActiveRole === 'TEACHER'
        ? profiles.teacherFullName ?? null
        : validActiveRole === 'PARENT'
          ? profiles.parentFullName ?? null
          : validActiveRole === 'STUDENT'
            ? profiles.studentFullName ?? null
            : profiles.teacherFullName ?? profiles.parentFullName ?? profiles.studentFullName ?? null;

    return {
      user: {
        id: identitySession.userId,
        phoneNormalized: identitySession.phoneNormalized,
        fullName,
        email: identitySession.email,
        isActive: identitySession.isActive,
        mustChangePassword: Boolean(identitySession.mustChangePassword),
      },
      activeRole: validActiveRole,
      assignedRoles,
      roles: effectiveRoles,
      profiles,
      session: {
        id: identitySession.sessionId,
        expiresAt: identitySession.expiresAt,
      },
    };
  } catch {
    return null;
  }
}
