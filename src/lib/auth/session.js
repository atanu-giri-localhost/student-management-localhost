import { hashSessionToken } from '@/lib/auth/crypto';
import { hydrateUserProfiles } from '@/lib/auth/profile-hydration';
import { D1_BINDINGS, getDomainDb, resolveWorkerEnv, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { nowIso } from '@/lib/dates/format';
import { jsonError } from '@/lib/http/response';
import { readConfigString } from '@/lib/whatsapp/provider';
import { findActiveSessionByTokenHash } from '@/modules/auth/auth.repository';

export const DEFAULT_COOKIE_NAME = 'sms_session';
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days
const MAX_RAW_COOKIE_LENGTH = 512;
const MAX_SESSION_TOKEN_LENGTH = 256;

/**
 * Resolve `SESSION_SECRET` from workerEnv or process.env.
 *
 * @param {Record<string, unknown>} [workerEnv]
 * @returns {string}
 */
export function getSessionSecret(workerEnv = {}) {
  const secret = readConfigString(workerEnv, 'SESSION_SECRET');
  if (!secret || secret.length < 16) {
    throw new Error('SESSION_SECRET is missing or too short (minimum 16 characters).');
  }
  return secret;
}

/**
 * Resolve the configured session cookie name (`sms_session`).
 *
 * @param {Record<string, unknown>} [workerEnv]
 * @returns {string}
 */
export function getSessionCookieName(workerEnv = {}) {
  return readConfigString(workerEnv, 'COOKIE_NAME', DEFAULT_COOKIE_NAME) || DEFAULT_COOKIE_NAME;
}

/**
 * Determine whether the `Secure` attribute should be set on session cookies.
 * Always returns `true` when `ENVIRONMENT` (or `NODE_ENV`) is `production`.
 *
 * @param {Record<string, unknown>} [workerEnv]
 * @returns {boolean}
 */
export function shouldUseSecureCookie(workerEnv = {}) {
  const environment = String(
    readConfigString(workerEnv, 'ENVIRONMENT', readConfigString(workerEnv, 'NODE_ENV', 'development')) ||
      'development'
  )
    .trim()
    .toLowerCase();
  if (environment === 'production') {
    return true;
  }

  const cookieSecure = readConfigString(workerEnv, 'COOKIE_SECURE');
  if (cookieSecure === 'true') return true;
  if (cookieSecure === 'false') return false;
  return false;
}

/**
 * Extract a named cookie value from the HTTP `Cookie` header with bounded length checks.
 *
 * @param {Request} request
 * @param {string} cookieName
 * @returns {string | null}
 */
export function readCookieFromRequest(request, cookieName = DEFAULT_COOKIE_NAME) {
  const header = request?.headers?.get('cookie');
  if (!header) return null;

  const pairs = header.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const name = pair.slice(0, idx).trim();
    if (name === cookieName) {
      const val = pair.slice(idx + 1).trim();
      if (!val || val.length > MAX_RAW_COOKIE_LENGTH) {
        return null;
      }
      let decoded = val;
      try {
        decoded = decodeURIComponent(val);
      } catch {
        decoded = val;
      }
      if (!decoded || decoded.length > MAX_SESSION_TOKEN_LENGTH) {
        return null;
      }
      return decoded;
    }
  }
  return null;
}

/**
 * Build a hardened `Set-Cookie` header value (`HttpOnly`, `SameSite=Lax`, conditional `Secure`).
 *
 * @param {string} rawToken
 * @param {{ cookieName?: string, maxAgeSeconds?: number, secure?: boolean }} [options]
 * @returns {string}
 */
export function buildSessionCookieHeader(rawToken, options = {}) {
  const {
    cookieName = DEFAULT_COOKIE_NAME,
    maxAgeSeconds = SESSION_MAX_AGE_SECONDS,
    secure = false,
  } = options;

  const directives = [
    `${cookieName}=${encodeURIComponent(rawToken)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) {
    directives.push('Secure');
  }
  return directives.join('; ');
}

/**
 * Build a `Set-Cookie` header clearing the session cookie immediately (`Max-Age=0`).
 *
 * @param {{ cookieName?: string, secure?: boolean }} [options]
 * @returns {string}
 */
export function buildClearSessionCookieHeader(options = {}) {
  return buildSessionCookieHeader('', {
    cookieName: options.cookieName,
    maxAgeSeconds: 0,
    secure: options.secure,
  });
}

function isDatabaseOrBindingError(error) {
  if (error instanceof WorkerBindingError) {
    return true;
  }
  const msg = String(error?.message || '');
  return msg.includes('D1') || msg.includes('SQLITE') || msg.includes('database');
}

/**
 * Hydrate the authenticated session context from request cookies + `DB_IDENTITY` `sessions`,
 * followed by role-scoped profile hydration from `DB_STUDENTS` / `DB_ACADEMICS`.
 * Returns `{ ok: true, session, identityDb, workerEnv }` or `{ ok: false, response }`.
 *
 * @param {Request} request
 * @param {{ requestId?: string, explicitEnv?: Record<string, unknown>, allowPasswordChangePending?: boolean }} [options]
 */
export async function requireAuth(request, options = {}) {
  const { requestId, explicitEnv, allowPasswordChangePending = false } = options;

  try {
    const workerEnv = await resolveWorkerEnv(explicitEnv);
    const identityDb = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
    const cookieName = getSessionCookieName(workerEnv);
    const rawToken = readCookieFromRequest(request, cookieName);

    if (!rawToken) {
      return {
        ok: false,
        response: jsonError('UNAUTHENTICATED', 'Authentication required.', {
          status: 401,
          requestId,
        }),
      };
    }

    const tokenHash = await hashSessionToken(rawToken);
    const identitySession = await findActiveSessionByTokenHash(identityDb, tokenHash, nowIso());

    if (!identitySession) {
      return {
        ok: false,
        response: jsonError('UNAUTHENTICATED', 'Session is missing, expired, or revoked.', {
          status: 401,
          requestId,
        }),
      };
    }

    const assignedRoles = Array.isArray(identitySession.assignedRoles)
      ? identitySession.assignedRoles
      : Array.isArray(identitySession.roles)
        ? identitySession.roles
        : [];
    const rawActiveRole = identitySession.activeRole ?? null;
    if (rawActiveRole && !assignedRoles.includes(rawActiveRole)) {
      return {
        ok: false,
        response: jsonError('UNAUTHENTICATED', 'Active portal role is no longer valid for this account.', {
          status: 401,
          requestId,
        }),
      };
    }

    const validActiveRole = rawActiveRole;
    if (!allowPasswordChangePending && validActiveRole === 'STUDENT' && identitySession.mustChangePassword) {
      return {
        ok: false,
        response: jsonError('PASSWORD_CHANGE_REQUIRED', 'Please change your password before continuing.', {
          status: 403,
          requestId,
        }),
      };
    }
    const effectiveRoles = validActiveRole ? [validActiveRole] : assignedRoles;

    const profiles = await hydrateUserProfiles(workerEnv, {
      userId: identitySession.userId,
      roles: effectiveRoles,
    });

    return {
      ok: true,
      session: {
        ...identitySession,
        mustChangePassword: Boolean(identitySession.mustChangePassword),
        activeRole: validActiveRole,
        assignedRoles,
        roles: effectiveRoles,
        profiles,
      },
      identityDb,
      workerEnv,
    };
  } catch (error) {
    if (!isDatabaseOrBindingError(error)) {
      console.error(
        JSON.stringify({
          level: 'ERROR',
          event: 'REQUIRE_AUTH_ERROR',
          requestId: requestId ?? null,
          errorName: error?.name ?? 'Error',
          message: String(error?.message || 'Unexpected authentication error').slice(0, 200),
        })
      );
    }

    return {
      ok: false,
      response: jsonError('DB_UNAVAILABLE', 'Authentication service is unavailable.', {
        status: 503,
        requestId,
      }),
    };
  }
}

/**
 * Verify that an authenticated session holds at least one of `allowedRoles`.
 * When `session.activeRole` is set, confirms membership in `session.assignedRoles` (when present)
 * and evaluates authorization solely against `[session.activeRole]`.
 * Returns `null` if authorized or a `403 FORBIDDEN` Response otherwise.
 *
 * @param {{ activeRole?: string | null, assignedRoles?: string[], roles: string[] }} session
 * @param {string[]} allowedRoles
 * @param {string} [requestId]
 * @returns {Response | null}
 */
export function requireRole(session, allowedRoles, requestId) {
  if (
    session?.activeRole &&
    Array.isArray(session?.assignedRoles) &&
    !session.assignedRoles.includes(session.activeRole)
  ) {
    return jsonError('FORBIDDEN', 'You do not have permission to perform this action.', {
      status: 403,
      requestId,
    });
  }

  const userRoles = session?.activeRole
    ? [session.activeRole]
    : Array.isArray(session?.roles)
      ? session.roles
      : [];
  const hasPermission = allowedRoles.some((role) => userRoles.includes(role));

  if (!hasPermission) {
    return jsonError('FORBIDDEN', 'You do not have permission to perform this action.', {
      status: 403,
      requestId,
    });
  }
  return null;
}

/**
 * Extract normalized client IP address from Cloudflare `cf-connecting-ip` header.
 * Ignores spoofable `x-forwarded-for` unless `TRUST_PROXY_HEADERS === 'true'`,
 * and returns `null` when unknown instead of collapsing clients onto `'127.0.0.1'`.
 *
 * @param {Request} request
 * @param {Record<string, unknown>} [workerEnv]
 * @returns {string | null}
 */
export function getClientIp(request, workerEnv = {}) {
  const cfIp = request?.headers?.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp.slice(0, 64);

  if (readConfigString(workerEnv, 'TRUST_PROXY_HEADERS') === 'true') {
    const xRealIp = request?.headers?.get('x-real-ip')?.trim();
    if (xRealIp) return xRealIp.slice(0, 64);
    const xff = request?.headers?.get('x-forwarded-for');
    if (xff) {
      const hops = xff
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      if (hops.length > 0) {
        return hops[hops.length - 1].slice(0, 64);
      }
    }
  }

  return null;
}
