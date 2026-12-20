import {
  formatDobPassword,
  generateOtpCode,
  generateSessionToken,
  hashOtp,
  hashPassword,
  hashSessionToken,
  timingSafeEqualHex,
  verifyPassword,
} from '@/lib/auth/crypto';
import { hydrateUserProfiles } from '@/lib/auth/profile-hydration';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { getSessionSecret, SESSION_MAX_AGE_SECONDS } from '@/lib/auth/session';
import { addDaysIso, addMinutesIso, isExpiredIso, nowIso } from '@/lib/dates/format';
import { resolveRoleForPortal, sortRolesCanonically } from '@/lib/portals';
import { createWhatsAppProvider, readConfigString } from '@/lib/whatsapp/provider';
import { createAuditOutboxStatement } from '@/modules/audit/audit.service';
import {
  completeOtpChallengeOutcome,
  consumeIpRateLimitAttempt,
  consumeOtpAndCreateSessionBatch,
  consumeOtpPhoneRateLimitAttempt,
  deleteIpRateLimitById,
  deleteOtpChallengeById,
  deleteOtpPhoneRateLimitById,
  findActiveSessionByTokenHash,
  findLatestOtpPhoneRateLimit,
  findLatestPendingOtpChallengeByPhone,
  findUserForAuthByPhone,
  findUserPasswordAuthById,
  findUserRolesByUserId,
  incrementOtpChallengeAttempts,
  insertOtpChallenge,
  recordFailedPasswordAttempt,
  resetPasswordAttemptsAndCreateSessionBatch,
  revokeAllSessionsForUserBatch,
  revokeSessionById,
  updateOtpChallengeDelivery,
  updateSessionActiveRole,
  issueStudentSetupBatch,
} from '@/modules/auth/auth.repository';

const GENERIC_OTP_RESPONSE_MESSAGE =
  'If the phone number is registered, an OTP has been dispatched via WhatsApp.';

const OTP_COOLDOWN_SECONDS = 60;
const OTP_MAX_IP_PER_HOUR = 5;
const OTP_MAX_PHONE_PER_HOUR = 5;
const OTP_MAX_PHONE_PER_DAY = 10;
const OTP_REQUEST_IP_SCOPE = 'OTP_REQUEST_IP';
const DUMMY_OTP_HASH_HEX = '0'.repeat(64);

function logAuthWarn(event, details = {}) {
  console.warn(
    JSON.stringify({
      level: 'WARN',
      event,
      ...details,
    })
  );
}

const TENANT_OUTAGE_ERROR_CODES = new Set([
  'WHATSAPP_NOT_READY',
  'AUTHENTICATION_REQUIRED',
  'INSUFFICIENT_WALLET_BALANCE',
  'HTTP_REDIRECT',
  'INVALID_PROVIDER_RESPONSE',
  'PROVIDER_REQUEST_FAILED',
]);

function isRecipientRejectionFailure(delivery) {
  if (!delivery || TENANT_OUTAGE_ERROR_CODES.has(delivery.errorCode)) {
    return false;
  }
  const status = Number(delivery.httpStatus ?? 0);
  return status === 400 || status === 404 || status === 410 || status === 422;
}

function parsePositiveInt(rawValue, fallback) {
  const parsed = Number.parseInt(String(rawValue ?? ''), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Custom domain error carrying HTTP status and API error code.
 */
export class AuthServiceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} status
   * @param {Record<string, unknown>} [extra]
   */
  constructor(code, message, status, extra = {}) {
    super(message);
    this.name = 'AuthServiceError';
    this.code = code;
    this.status = status;
    this.extra = extra;
  }
}

/**
 * Request a WhatsApp OTP challenge with decoupled D1-backed throttling,
 * active/portal eligibility pre-checks, and strict anti-enumeration.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {Record<string, unknown>} workerEnv
 * @param {{
 *   phoneNormalized: string,
 *   portal?: string | null,
 *   clientIp: string | null,
 *   requestId?: string | null,
 *   nowDate?: Date,
 * }} params
 */
export async function requestOtpService(
  db,
  workerEnv,
  { phoneNormalized, portal = null, clientIp = null, requestId = null, nowDate = new Date() }
) {
  const expiryMinutes = parsePositiveInt(readConfigString(workerEnv, 'OTP_EXPIRY_MINUTES'), 5);
  const cooldownSeconds = parsePositiveInt(
    readConfigString(workerEnv, 'OTP_RESEND_COOLDOWN_SECONDS'),
    OTP_COOLDOWN_SECONDS
  );
  const environment = String(
    readConfigString(workerEnv, 'ENVIRONMENT', readConfigString(workerEnv, 'NODE_ENV', 'development')) ||
      'development'
  )
    .trim()
    .toLowerCase();

  if (environment === 'production' && !clientIp) {
    throw new AuthServiceError(
      'RATE_LIMIT_CONTEXT_MISSING',
      'Client network identity could not be verified.',
      400
    );
  }

  // 0. Validate WhatsApp provider config uniformly before any user lookup or D1 write.
  let whatsapp;
  try {
    whatsapp = createWhatsAppProvider(workerEnv);
  } catch (error) {
    console.error(
      JSON.stringify({
        level: 'ERROR',
        event: 'WHATSAPP_PROVIDER_CONFIG_ERROR',
        errorName: error?.name ?? 'Error',
        message: String(error?.message || 'WhatsApp provider configuration error').slice(0, 200),
      })
    );
    throw new AuthServiceError(
      'WHATSAPP_PROVIDER_UNAVAILABLE',
      'WhatsApp OTP delivery service is temporarily unavailable. Please contact your administrator.',
      503
    );
  }

  const currentIso = nowIso(nowDate);
  const oneHourAgoIso = addMinutesIso(-60, nowDate);
  const oneDayAgoIso = addDaysIso(-1, nowDate);
  const cooldownSinceIso = new Date(nowDate.getTime() - cooldownSeconds * 1000).toISOString();
  const sessionSecret = getSessionSecret(workerEnv);
  const phoneHash = await hashOtp(sessionSecret, 'otp-rl', phoneNormalized, 'v1');
  const phoneHashPrefix = phoneHash.slice(0, 12);

  // 1. Enforce atomic per-IP hourly limit in auth_rate_limits before user lookup.
  let ipRlId = null;
  if (clientIp) {
    ipRlId = crypto.randomUUID();
    const ipLimitRes = await consumeIpRateLimitAttempt(db, {
      id: ipRlId,
      scope: OTP_REQUEST_IP_SCOPE,
      ipAddress: clientIp,
      sinceIso: oneHourAgoIso,
      maxRequests: OTP_MAX_IP_PER_HOUR,
      createdAt: currentIso,
    });
    if (Number(ipLimitRes?.meta?.changes ?? 0) !== 1) {
      logAuthWarn('OTP_REQUEST_RATE_LIMITED', {
        reason: 'IP_HOUR_LIMIT',
        requestId,
        portal: portal || null,
        phoneHashPrefix,
      });
      throw new AuthServiceError(
        'RATE_LIMITED',
        'Too many OTP requests from this network. Please wait before trying again.',
        429,
        { retryAfterSeconds: 3600 }
      );
    }
  }

  // 2. Enforce atomic per-phone cooldown + hourly/daily caps via keyed HMAC phone hash.
  const phoneRlId = crypto.randomUUID();
  const phoneLimitAllowed = await consumeOtpPhoneRateLimitAttempt(db, {
    id: phoneRlId,
    phoneHash,
    nowIso: currentIso,
    cooldownSinceIso,
    hourSinceIso: oneHourAgoIso,
    daySinceIso: oneDayAgoIso,
    maxPerHour: OTP_MAX_PHONE_PER_HOUR,
    maxPerDay: OTP_MAX_PHONE_PER_DAY,
  });
  if (!phoneLimitAllowed) {
    if (ipRlId) {
      await deleteIpRateLimitById(db, ipRlId);
    }
    const latestPhoneLimit = await findLatestOtpPhoneRateLimit(db, phoneHash);
    let withinCooldown = false;
    let retryAfterSeconds = 60;
    if (latestPhoneLimit?.created_at) {
      const elapsedMs = nowDate.getTime() - Date.parse(latestPhoneLimit.created_at);
      const cooldownMs = cooldownSeconds * 1000;
      if (Number.isFinite(elapsedMs) && elapsedMs < cooldownMs) {
        withinCooldown = true;
        retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
      }
    }
    logAuthWarn('OTP_REQUEST_RATE_LIMITED', {
      reason: 'PHONE_LIMIT',
      requestId,
      portal: portal || null,
      phoneHashPrefix,
    });
    throw new AuthServiceError(
      'RATE_LIMITED',
      withinCooldown
        ? `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`
        : 'Too many OTP requests for this phone number. Please wait before trying again.',
      429,
      { retryAfterSeconds }
    );
  }

  // 3. Pre-check user existence, active status, roles, and portal before creating otp_challenges or calling WhatsApp.
  const user = await findUserForAuthByPhone(db, phoneNormalized);
  let userRoles = [];
  if (user && user.is_active === 1) {
    userRoles = await findUserRolesByUserId(db, user.id);
  }

  let suppressReason = null;
  if (!user) {
    suppressReason = 'UNREGISTERED';
  } else if (user.is_active !== 1) {
    suppressReason = 'INACTIVE';
  } else if (userRoles.length === 0) {
    suppressReason = 'NO_ROLES';
  } else if (portal && !resolveRoleForPortal(portal, userRoles)) {
    suppressReason = 'PORTAL_MISMATCH';
  }

  if (suppressReason) {
    await hashOtp(sessionSecret, 'dummy-suppress', phoneNormalized, '000000');
    logAuthWarn('OTP_REQUEST_SUPPRESSED', {
      reason: suppressReason,
      portal: portal || null,
      requestId,
      phoneHashPrefix,
    });
    return {
      message: GENERIC_OTP_RESPONSE_MESSAGE,
      cooldownSeconds,
    };
  }

  // 4. Eligible account: persist pending OTP challenge (guards already enforced above) and dispatch.
  const challengeId = crypto.randomUUID();
  const otpCode = generateOtpCode();
  const otpHash = await hashOtp(sessionSecret, challengeId, phoneNormalized, otpCode);
  const expiresAt = addMinutesIso(expiryMinutes, nowDate);

  const insertRes = await insertOtpChallenge(db, {
    id: challengeId,
    phoneNormalized,
    otpHash,
    expiresAt,
    requestIp: clientIp ?? null,
    createdAt: currentIso,
    skipRateLimitGuard: true,
  });

  if (Number(insertRes?.meta?.changes ?? 0) !== 1) {
    await deleteOtpPhoneRateLimitById(db, phoneRlId);
    throw new AuthServiceError(
      'WHATSAPP_PROVIDER_UNAVAILABLE',
      'WhatsApp OTP delivery is temporarily unavailable. Please try again in a few moments.',
      503
    );
  }

  let delivery = null;
  try {
    delivery = await whatsapp.sendOtp({
      phoneNormalized,
      otpCode,
      challengeId,
      expiryMinutes,
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        level: 'ERROR',
        event: 'WHATSAPP_OTP_DISPATCH_ERROR',
        challengeId,
        errorName: error?.name ?? 'Error',
        message: String(error?.message || 'WhatsApp dispatch error').slice(0, 200),
      })
    );
    await deleteOtpChallengeById(db, challengeId);
    await deleteOtpPhoneRateLimitById(db, phoneRlId);
    throw new AuthServiceError(
      'WHATSAPP_PROVIDER_UNAVAILABLE',
      'WhatsApp OTP delivery is temporarily unavailable. Please try again in a few moments.',
      503
    );
  }

  if (delivery?.ok) {
    await completeOtpChallengeOutcome(db, {
      challengeId,
      phoneNormalized,
      deliveryStatus: 'DELIVERED',
      providerJobId: delivery.providerJobId ?? null,
      nowIso: currentIso,
    });
  } else {
    logAuthWarn('WHATSAPP_OTP_DELIVERY_FAILED', {
      challengeId,
      errorCode: delivery?.errorCode ?? 'DELIVERY_FAILED',
      httpStatus: delivery?.httpStatus ?? null,
    });

    if (isRecipientRejectionFailure(delivery)) {
      await completeOtpChallengeOutcome(db, {
        challengeId,
        phoneNormalized,
        deliveryStatus: 'FAILED',
        providerJobId: null,
        nowIso: currentIso,
      });
    } else if (delivery?.status === 'unknown') {
      // Unknown outcome (e.g., 12s timeout after POST): keep record for delayed arrival verification,
      // avoid invalidating earlier unconsumed challenges, and surface 503 instead of a fake 200.
      await updateOtpChallengeDelivery(db, challengeId, 'FAILED', null);
      throw new AuthServiceError(
        'WHATSAPP_PROVIDER_UNAVAILABLE',
        'WhatsApp OTP delivery timed out. Please wait a moment or try requesting again.',
        503
      );
    } else {
      // Confirmed outage: remove unsent challenge and phone cooldown row while keeping IP limit consumed.
      await deleteOtpChallengeById(db, challengeId);
      await deleteOtpPhoneRateLimitById(db, phoneRlId);
      throw new AuthServiceError(
        'WHATSAPP_PROVIDER_UNAVAILABLE',
        'WhatsApp OTP delivery is temporarily unavailable. Please try again in a few moments.',
        503
      );
    }
  }

  // Always return identical payload for healthy or suppressed outcomes.
  return {
    message: GENERIC_OTP_RESPONSE_MESSAGE,
    cooldownSeconds,
  };
}

/**
 * Verify a 6-digit OTP challenge and issue a D1-backed session atomically.
 * Enforces optional portal authorization only after OTP + active user validation succeeds.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {Record<string, unknown>} workerEnv
 * @param {{
 *   phoneNormalized: string,
 *   otp: string,
 *   portal?: string | null,
 *   userAgent: string | null,
 *   clientIp: string | null,
 *   requestId?: string | null,
 *   nowDate?: Date,
 * }} params
 */
export async function verifyOtpService(
  db,
  workerEnv,
  { phoneNormalized, otp, portal = null, userAgent, clientIp, requestId = null, nowDate = new Date() }
) {
  const maxAttempts = parsePositiveInt(readConfigString(workerEnv, 'OTP_MAX_ATTEMPTS'), 3);
  const maxVerifyPerIp = parsePositiveInt(readConfigString(workerEnv, 'OTP_VERIFY_MAX_PER_IP'), 15);
  const verifyWindowMinutes = parsePositiveInt(readConfigString(workerEnv, 'OTP_VERIFY_WINDOW_MINUTES'), 15);
  const environment = String(
    readConfigString(workerEnv, 'ENVIRONMENT', readConfigString(workerEnv, 'NODE_ENV', 'development')) ||
      'development'
  )
    .trim()
    .toLowerCase();

  if (environment === 'production' && !clientIp) {
    throw new AuthServiceError(
      'RATE_LIMIT_CONTEXT_MISSING',
      'Client network identity could not be verified.',
      400
    );
  }

  const currentIso = nowIso(nowDate);
  const sessionSecret = getSessionSecret(workerEnv);
  const phoneHash = await hashOtp(sessionSecret, 'otp-rl', phoneNormalized, 'v1');
  const phoneHashPrefix = phoneHash.slice(0, 12);

  if (clientIp) {
    const windowSinceIso = addMinutesIso(-verifyWindowMinutes, nowDate);
    const limitRes = await consumeIpRateLimitAttempt(db, {
      scope: 'OTP_VERIFY',
      ipAddress: clientIp,
      sinceIso: windowSinceIso,
      maxRequests: maxVerifyPerIp,
      createdAt: currentIso,
    });
    if (Number(limitRes?.meta?.changes ?? 0) !== 1) {
      logAuthWarn('OTP_VERIFY_RATE_LIMITED', {
        reason: 'IP_WINDOW_LIMIT',
        portal: portal || null,
        requestId,
        phoneHashPrefix,
      });
      throw new AuthServiceError(
        'RATE_LIMITED',
        'Too many OTP verification attempts from this network. Please wait before trying again.',
        429,
        { retryAfterSeconds: verifyWindowMinutes * 60 }
      );
    }
  }

  const challenge = await findLatestPendingOtpChallengeByPhone(db, phoneNormalized);
  if (!challenge) {
    const dummyHash = await hashOtp(sessionSecret, 'dummy-verify', phoneNormalized, otp);
    timingSafeEqualHex(dummyHash, DUMMY_OTP_HASH_HEX);
    logAuthWarn('INVALID_OTP', {
      reason: 'NO_PENDING_CHALLENGE',
      portal: portal || null,
      requestId,
      phoneHashPrefix,
    });
    throw new AuthServiceError('INVALID_OTP', 'Invalid or expired verification code.', 401);
  }
  if (challenge.consumed_at !== null || challenge.attempts >= maxAttempts || isExpiredIso(challenge.expires_at, nowDate)) {
    const dummyHash = await hashOtp(sessionSecret, 'dummy-verify', phoneNormalized, otp);
    timingSafeEqualHex(dummyHash, DUMMY_OTP_HASH_HEX);
    if (challenge.attempts >= maxAttempts) {
      logAuthWarn('ATTEMPTS_EXHAUSTED', {
        reason: 'ALREADY_EXHAUSTED',
        portal: portal || null,
        requestId,
        phoneHashPrefix,
      });
    } else {
      logAuthWarn('INVALID_OTP', {
        reason: challenge.consumed_at !== null ? 'ALREADY_CONSUMED' : 'EXPIRED',
        portal: portal || null,
        requestId,
        phoneHashPrefix,
      });
    }
    throw new AuthServiceError('INVALID_OTP', 'Invalid or expired verification code.', 401);
  }

  const candidateHash = await hashOtp(sessionSecret, challenge.id, phoneNormalized, otp);
  const isMatch = timingSafeEqualHex(candidateHash, challenge.otp_hash);

  if (!isMatch) {
    await incrementOtpChallengeAttempts(db, challenge.id, maxAttempts);
    if (challenge.attempts + 1 >= maxAttempts) {
      logAuthWarn('ATTEMPTS_EXHAUSTED', {
        reason: 'MAX_ATTEMPTS_REACHED',
        portal: portal || null,
        requestId,
        phoneHashPrefix,
      });
    } else {
      logAuthWarn('INVALID_OTP', {
        reason: 'CODE_MISMATCH',
        portal: portal || null,
        requestId,
        phoneHashPrefix,
      });
    }
    throw new AuthServiceError('INVALID_OTP', 'Invalid or expired verification code.', 401);
  }

  const user = await findUserForAuthByPhone(db, phoneNormalized);
  if (!user || user.is_active !== 1) {
    await incrementOtpChallengeAttempts(db, challenge.id, maxAttempts);
    logAuthWarn('INVALID_OTP', {
      reason: !user ? 'USER_NOT_FOUND' : 'USER_INACTIVE',
      portal: portal || null,
      requestId,
      phoneHashPrefix,
    });
    throw new AuthServiceError('INVALID_OTP', 'Invalid or expired verification code.', 401);
  }

  const userRoles = await findUserRolesByUserId(db, user.id);
  if (userRoles.length === 0) {
    logAuthWarn('PORTAL_FORBIDDEN', {
      reason: 'NO_ROLES',
      portal: portal || null,
      requestId,
      phoneHashPrefix,
    });
    throw new AuthServiceError(
      'PORTAL_FORBIDDEN',
      'Your account does not have access to the selected portal.',
      403
    );
  }

  let activeRole = null;
  if (portal) {
    const resolvedRole = resolveRoleForPortal(portal, userRoles);
    if (!resolvedRole) {
      logAuthWarn('PORTAL_FORBIDDEN', {
        reason: 'PORTAL_MISMATCH',
        portal,
        requestId,
        phoneHashPrefix,
      });
      throw new AuthServiceError(
        'PORTAL_FORBIDDEN',
        'Your account does not have access to the selected portal.',
        403
      );
    }
    activeRole = resolvedRole;
  } else if (userRoles.length === 1) {
    activeRole = userRoles[0];
  }

  const sessionId = crypto.randomUUID();
  const rawSessionToken = generateSessionToken();
  const tokenHash = await hashSessionToken(rawSessionToken);
  const sessionExpiresAt = addDaysIso(SESSION_MAX_AGE_SECONDS / 86_400, nowDate);

  const batchResults = await consumeOtpAndCreateSessionBatch(db, {
    challengeId: challenge.id,
    nowIso: currentIso,
    maxAttempts,
    session: {
      id: sessionId,
      userId: user.id,
      tokenHash,
      activeRole,
      expiresAt: sessionExpiresAt,
      userAgent,
      ipAddress: clientIp,
    },
  });

  if (
    Number(batchResults?.[0]?.meta?.changes ?? 0) !== 1 ||
    Number(batchResults?.[1]?.meta?.changes ?? 0) !== 1
  ) {
    await revokeSessionById(db, sessionId, nowIso(nowDate));
    logAuthWarn('INVALID_OTP', {
      reason: 'BATCH_CONFLICT',
      portal: portal || null,
      requestId,
      phoneHashPrefix,
    });
    throw new AuthServiceError('INVALID_OTP', 'Invalid or expired verification code.', 401);
  }

  const identitySession = await findActiveSessionByTokenHash(db, tokenHash, currentIso);
  if (!identitySession) {
    throw new AuthServiceError('UNAUTHENTICATED', 'Failed to establish active user session.', 401);
  }

  const effectiveRoles = activeRole ? [activeRole] : userRoles;
  const profiles = await hydrateUserProfiles(workerEnv, {
    userId: identitySession.userId,
    roles: effectiveRoles,
  });

  return {
    rawSessionToken,
    session: {
      ...identitySession,
      activeRole,
      assignedRoles: userRoles,
      roles: effectiveRoles,
      profiles,
    },
  };
}

/**
 * Switch the active portal role on an existing authenticated session and re-hydrate scoped profiles.
 *
 * @param {import('@cloudflare/workers-types').D1Database} identityDb
 * @param {Record<string, unknown>} workerEnv
 * @param {{
 *   session: {
 *     sessionId: string,
 *     userId: string,
 *     phoneNormalized: string,
 *     email: string | null,
 *     isActive: boolean,
 *     expiresAt: string,
 *     assignedRoles?: string[],
 *     roles?: string[],
 *   },
 *   portal: string,
 * }} params
 */
export async function switchSessionPortalService(identityDb, workerEnv, { session, portal }) {
  const assignedRoles = sortRolesCanonically(
    Array.isArray(session?.assignedRoles) ? session.assignedRoles : session?.roles
  );
  const targetRole = resolveRoleForPortal(portal, assignedRoles);
  if (!targetRole) {
    throw new AuthServiceError(
      'PORTAL_FORBIDDEN',
      'Your account does not have access to the selected portal.',
      403
    );
  }

  const updateResult = await updateSessionActiveRole(identityDb, session.sessionId, targetRole);
  if (Number(updateResult?.meta?.changes ?? 0) !== 1) {
    throw new AuthServiceError('UNAUTHENTICATED', 'Session is missing, expired, or revoked.', 401);
  }

  const effectiveRoles = [targetRole];
  const profiles = await hydrateUserProfiles(workerEnv, {
    userId: session.userId,
    roles: effectiveRoles,
  });

  return {
    user: {
      id: session.userId,
      phoneNormalized: session.phoneNormalized,
      email: session.email ?? null,
      isActive: Boolean(session.isActive),
    },
    activeRole: targetRole,
    assignedRoles,
    roles: effectiveRoles,
    profiles,
    session: {
      id: session.sessionId,
      expiresAt: session.expiresAt,
    },
  };
}

/**
 * Revoke the caller's active session on logout.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{ sessionId: string, nowDate?: Date }} params
 */
export async function logoutService(db, { sessionId, nowDate = new Date() }) {
  await revokeSessionById(db, sessionId, nowIso(nowDate));
  return { loggedOut: true };
}

/**
 * Administratively revoke all active sessions for a target user with immutable audit log.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{
 *   actorSession: { userId: string },
 *   targetUserId: string,
 *   clientIp: string,
 *   requestId: string,
 *   nowDate?: Date,
 * }} params
 */
export async function revokeUserSessionsService(
  identityDb,
  { actorSession, targetUserId, clientIp, requestId, nowDate = new Date() }
) {
  const targetUser = await findUserPasswordAuthById(identityDb, targetUserId);
  if (!targetUser) {
    throw new AuthServiceError('NOT_FOUND', 'User not found.', 404);
  }

  const currentIso = nowIso(nowDate);
  const auditStatement = createAuditOutboxStatement(identityDb, {
    actorUserId: actorSession.userId,
    action: 'REVOKE',
    entityType: 'SESSION',
    entityId: targetUserId,
    newValues: { revokedAllActiveSessions: true, targetUserId },
    ipAddress: clientIp ?? null,
    requestId,
    createdAt: currentIso,
  });

  const [revokeResult] = await revokeAllSessionsForUserBatch(identityDb, {
    targetUserId,
    nowIso: currentIso,
    auditStatement,
  });

  return {
    targetUserId,
    revokedCount: Number(revokeResult?.meta?.changes ?? 0),
  };
}

const MAX_PASSWORD_FAILURES = 5;
const PASSWORD_LOCKOUT_MINUTES = 15;

/**
 * Authenticate a student using Class + Roll Number + Password (defaulting to student DOB `YYYY-MM-DD`
 * if no password hash has been persisted yet).
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {{
 *   classId: string,
 *   rollNumber: string,
 *   password: string,
 *   setupCode?: string,
 *   requestId?: string,
 *   userAgent: string | null,
 *   clientIp: string,
 *   nowDate?: Date,
 * }} params
 */
export async function studentPasswordLoginService(
  workerEnv,
  { classId, rollNumber, password, setupCode, userAgent, clientIp, requestId, nowDate = new Date() }
) {
  const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
  const dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);

  const activeSession = await dbAcademics
    .prepare('SELECT id FROM academic_sessions WHERE is_active = 1 LIMIT 1')
    .first();

  if (!activeSession?.id) {
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Invalid class, roll number, or password.', 401);
  }

  const normalizedRoll = rollNumber.trim();
  const { results: enrollmentMatches } = await dbStudents
    .prepare(
      `SELECT s.id AS student_id, s.user_id, s.date_of_birth, s.lifecycle_status
       FROM enrollments e
       INNER JOIN students s ON s.id = e.student_id
       WHERE e.academic_session_id = ?
         AND e.class_id = ?
         AND LOWER(TRIM(e.roll_number)) = LOWER(?)
         AND e.enrollment_status = 'ACTIVE'
         AND s.lifecycle_status = 'ACTIVE'
       LIMIT 2`
    )
    .bind(activeSession.id, classId, normalizedRoll)
    .all();

  if (!Array.isArray(enrollmentMatches) || enrollmentMatches.length !== 1) {
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Invalid class, roll number, or password.', 401);
  }

  const studentMatch = enrollmentMatches[0];
  if (!studentMatch.user_id) {
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Invalid class, roll number, or password.', 401);
  }

  const user = await findUserPasswordAuthById(dbIdentity, studentMatch.user_id);
  if (!user || user.is_active !== 1) {
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Invalid class, roll number, or password.', 401);
  }

  const userRoles = await findUserRolesByUserId(dbIdentity, user.id);
  if (!userRoles.includes('STUDENT')) {
    throw new AuthServiceError('PORTAL_FORBIDDEN', 'This account does not have Student portal access.', 403);
  }

  if (user.locked_until && !isExpiredIso(user.locked_until, nowDate)) {
    throw new AuthServiceError(
      'ACCOUNT_LOCKED',
      'Too many failed login attempts. Please try again later.',
      429
    );
  }

  const currentIso = nowIso(nowDate);
  const attemptedSetupHash = setupCode ? await hashSessionToken(setupCode) : null;
  const passwordMatchesDob =
    password === formatDobPassword(studentMatch.date_of_birth) || password === studentMatch.date_of_birth;
  const credentialMatched = attemptedSetupHash
    ? user.student_setup_hash && user.student_setup_expires_at > currentIso &&
      timingSafeEqualHex(attemptedSetupHash, user.student_setup_hash)
    : user.password_hash && !user.student_setup_hash &&
      await verifyPassword(password, user.password_hash);

  if (!credentialMatched) {
    await recordFailedPasswordAttempt(dbIdentity, {
      userId: user.id,
      passwordHash: user.password_hash,
      setupHash: user.student_setup_hash,
      maxAttempts: MAX_PASSWORD_FAILURES,
      lockedUntil: addMinutesIso(PASSWORD_LOCKOUT_MINUTES, nowDate),
      nowIso: currentIso,
    });
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Invalid class, roll number, or credential.', 401);
  }
  if (attemptedSetupHash && passwordMatchesDob) {
    throw new AuthServiceError('VALIDATION_ERROR', 'Choose a password other than your date of birth.', 400);
  }

  const sessionId = crypto.randomUUID();
  const rawSessionToken = generateSessionToken();
  const tokenHash = await hashSessionToken(rawSessionToken);
  const sessionExpiresAt = addDaysIso(SESSION_MAX_AGE_SECONDS / 86_400, nowDate);
  const activeRole = 'STUDENT';

  const auditStatement = attemptedSetupHash
    ? createAuditOutboxStatement(dbIdentity, {
        actorUserId: user.id,
        action: 'UPDATE',
        entityType: 'USER_PASSWORD',
        entityId: user.id,
        newValues: { setupCompleted: true },
        ipAddress: clientIp,
        requestId,
        createdAt: currentIso,
        onlyIfChanged: true,
      })
    : null;
  const [, insertedSession] = await resetPasswordAttemptsAndCreateSessionBatch(dbIdentity, {
    userId: user.id,
    passwordHash: user.password_hash,
    setupHash: attemptedSetupHash,
    nextPasswordHash: attemptedSetupHash ? await hashPassword(password) : null,
    nowIso: currentIso,
    auditStatement,
    session: {
      id: sessionId,
      userId: user.id,
      tokenHash,
      activeRole,
      expiresAt: sessionExpiresAt,
      userAgent,
      ipAddress: clientIp,
    },
  });

  if (insertedSession.meta.changes !== 1) {
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Invalid class, roll number, or credential.', 401);
  }
  const identitySession = await findActiveSessionByTokenHash(dbIdentity, tokenHash, currentIso);
  if (!identitySession) {
    throw new AuthServiceError('UNAUTHENTICATED', 'Failed to establish active user session.', 401);
  }

  const effectiveRoles = [activeRole];
  const profiles = await hydrateUserProfiles(workerEnv, {
    userId: identitySession.userId,
    roles: effectiveRoles,
  });

  return {
    rawSessionToken,
    session: {
      ...identitySession,
      activeRole,
      assignedRoles: userRoles,
      roles: effectiveRoles,
      profiles,
    },
  };
}

/**
 * Issue a one-time setup code after an authorized admin verifies the student against admission records.
 * The raw code is returned only to the issuing administrator for private handoff.
 */
export async function issueStudentSetupService(workerEnv, actorSession, studentId, meta = {}) {
  const dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
  const student = await dbStudents
    .prepare("SELECT user_id FROM students WHERE id = ? AND lifecycle_status = 'ACTIVE'")
    .bind(studentId)
    .first();

  if (!student?.user_id) {
    throw new AuthServiceError('NOT_FOUND', 'Active student login account not found.', 404);
  }

  const issuedAt = new Date();
  const currentIso = nowIso(issuedAt);
  const expiresAt = addDaysIso(1, issuedAt);
  const setupCode = generateSessionToken();
  const setupHash = await hashSessionToken(setupCode);
  const auditStatement = createAuditOutboxStatement(dbIdentity, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'USER_PASSWORD',
    entityId: student.user_id,
    newValues: { setupIssued: true, verification: 'ADMIN_ADMISSION_RECORD' },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: currentIso,
    onlyIfChanged: true,
  });

  const [issued] = await issueStudentSetupBatch(dbIdentity, {
    userId: student.user_id,
    setupHash,
    expiresAt,
    nowIso: currentIso,
    auditStatement,
  });
  if (issued.meta.changes !== 1) {
    throw new AuthServiceError('NOT_FOUND', 'Active student login account not found.', 404);
  }
  return { setupCode, expiresAt };
}

export async function setStudentPasswordService(workerEnv, _actorSession, studentId, input) {
  const dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);

  const student = await dbStudents
    .prepare('SELECT id, user_id, date_of_birth FROM students WHERE id = ? LIMIT 1')
    .bind(studentId)
    .first();

  if (!student) {
    throw new AuthServiceError('NOT_FOUND', 'Student not found.', 404);
  }
  if (!student.user_id) {
    throw new AuthServiceError(
      'VALIDATION_ERROR',
      'Student does not have a linked login user account.',
      400
    );
  }

  const targetPassword = input.resetToDob ? formatDobPassword(student.date_of_birth) : input.password;
  if (!targetPassword || targetPassword.length < 6) {
    throw new AuthServiceError(
      'VALIDATION_ERROR',
      'Provide a password of at least 6 characters or choose Reset to DOB.',
      400
    );
  }

  const passwordHash = await hashPassword(targetPassword);
  const currentIso = nowIso();

  await dbIdentity
    .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
    .bind(passwordHash, currentIso, student.user_id)
    .run();

  return {
    studentId,
    userId: student.user_id,
    resetToDob: Boolean(input.resetToDob),
  };
}

/**
 * Allow an authenticated `STUDENT` to change their own password after verifying
 * their current password.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbIdentity
 * @param {{ userId: string, roles?: string[] }} actorSession
 * @param {{ currentPassword: string, newPassword: string }} input
 * @param {{ clientIp?: string | null, requestId?: string | null }} [meta]
 */
export async function changeStudentPasswordService(dbIdentity, actorSession, input, meta = {}) {
  const user = await findUserPasswordAuthById(dbIdentity, actorSession.userId);
  if (!user || user.is_active !== 1) {
    throw new AuthServiceError('NOT_FOUND', 'Active user account not found.', 404);
  }
  if (!user.password_hash) {
    throw new AuthServiceError(
      'SETUP_REQUIRED',
      'Complete your initial account setup before changing your password.',
      400
    );
  }

  const matched = await verifyPassword(input.currentPassword, user.password_hash);
  if (!matched) {
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Current password is incorrect.', 401);
  }

  const newHash = await hashPassword(input.newPassword);
  const currentIso = nowIso();
  const auditStatement = createAuditOutboxStatement(dbIdentity, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'USER_PASSWORD',
    entityId: actorSession.userId,
    newValues: { selfPasswordChanged: true },
    ipAddress: meta.clientIp ?? null,
    requestId: meta.requestId ?? null,
    createdAt: currentIso,
    onlyIfChanged: true,
  });

  await dbIdentity.batch([
    dbIdentity
      .prepare(
        `UPDATE users
         SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
         WHERE id = ?`
      )
      .bind(newHash, currentIso, actorSession.userId),
    auditStatement,
  ]);

  return { changed: true };
}
