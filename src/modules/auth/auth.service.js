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
  consumeOtpAndCreateSessionBatch,
  countRecentOtpRequestsByIp,
  findActiveSessionByTokenHash,
  findLatestOtpChallengeByPhone,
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
  updateUserPasswordWithAuditBatch,
} from '@/modules/auth/auth.repository';

const GENERIC_OTP_RESPONSE_MESSAGE =
  'If the phone number is registered, an OTP has been dispatched via WhatsApp.';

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
 * Request a WhatsApp OTP challenge with D1-backed throttling and strict anti-enumeration.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {Record<string, unknown>} workerEnv
 * @param {{ phoneNormalized: string, clientIp: string, nowDate?: Date }} params
 */
export async function requestOtpService(db, workerEnv, { phoneNormalized, clientIp, nowDate = new Date() }) {
  const expiryMinutes = parsePositiveInt(readConfigString(workerEnv, 'OTP_EXPIRY_MINUTES'), 5);
  const cooldownSeconds = parsePositiveInt(readConfigString(workerEnv, 'OTP_RESEND_COOLDOWN_SECONDS'), 60);
  const maxPerHourIp = 5;

  const currentIso = nowIso(nowDate);
  const oneHourAgoIso = addMinutesIso(-60, nowDate);

  // 1. Per-IP hourly rate limit (stateless across Workers isolates via D1).
  const ipRequestCount = await countRecentOtpRequestsByIp(db, clientIp, oneHourAgoIso);
  if (ipRequestCount >= maxPerHourIp) {
    throw new AuthServiceError(
      'RATE_LIMITED',
      'Too many OTP requests from this network. Please wait before trying again.',
      429,
      { retryAfterSeconds: 3600 }
    );
  }

  // 2. Per-phone resend cooldown (60 seconds).
  const latestForPhone = await findLatestOtpChallengeByPhone(db, phoneNormalized);
  if (latestForPhone?.created_at) {
    const elapsedMs = nowDate.getTime() - Date.parse(latestForPhone.created_at);
    const cooldownMs = cooldownSeconds * 1000;
    if (Number.isFinite(elapsedMs) && elapsedMs < cooldownMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
      throw new AuthServiceError(
        'RATE_LIMITED',
        `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`,
        429,
        { retryAfterSeconds }
      );
    }
  }

  // 3. Create challenge row with hashed OTP uniformly (anti-enumeration).
  const challengeId = crypto.randomUUID();
  const otpCode = generateOtpCode();
  const sessionSecret = getSessionSecret(workerEnv);
  const otpHash = await hashOtp(sessionSecret, challengeId, phoneNormalized, otpCode);
  const expiresAt = addMinutesIso(expiryMinutes, nowDate);

  await insertOtpChallenge(db, {
    id: challengeId,
    phoneNormalized,
    otpHash,
    expiresAt,
    requestIp: clientIp,
    createdAt: currentIso,
  });

  // 4. Only dispatch to external WhatsApp provider when an active user exists.
  const user = await findUserForAuthByPhone(db, phoneNormalized);
  if (user && user.is_active === 1) {
    try {
      const whatsapp = createWhatsAppProvider(workerEnv);
      const delivery = await whatsapp.sendOtp({
        phoneNormalized,
        otpCode,
        challengeId,
        expiryMinutes,
      });

      await updateOtpChallengeDelivery(
        db,
        challengeId,
        delivery.ok ? 'DELIVERED' : 'FAILED',
        delivery.providerJobId ?? null
      );
    } catch {
      await updateOtpChallengeDelivery(db, challengeId, 'FAILED', null);
    }
  } else {
    await updateOtpChallengeDelivery(db, challengeId, 'FAILED', null);
  }

  // Always return identical payload regardless of phone registration status.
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
 *   clientIp: string,
 *   nowDate?: Date,
 * }} params
 */
export async function verifyOtpService(
  db,
  workerEnv,
  { phoneNormalized, otp, portal = null, userAgent, clientIp, nowDate = new Date() }
) {
  const maxAttempts = parsePositiveInt(readConfigString(workerEnv, 'OTP_MAX_ATTEMPTS'), 3);
  const currentIso = nowIso(nowDate);

  const challenge = await findLatestPendingOtpChallengeByPhone(db, phoneNormalized);
  if (!challenge) {
    throw new AuthServiceError('INVALID_OTP', 'Invalid or expired verification code.', 401);
  }
  if (challenge.consumed_at !== null || challenge.attempts >= maxAttempts || isExpiredIso(challenge.expires_at, nowDate)) {
    throw new AuthServiceError('INVALID_OTP', 'Invalid or expired verification code.', 401);
  }

  const sessionSecret = getSessionSecret(workerEnv);
  const candidateHash = await hashOtp(sessionSecret, challenge.id, phoneNormalized, otp);
  const isMatch = timingSafeEqualHex(candidateHash, challenge.otp_hash);

  if (!isMatch) {
    await incrementOtpChallengeAttempts(db, challenge.id, maxAttempts);
    throw new AuthServiceError('INVALID_OTP', 'Invalid or expired verification code.', 401);
  }

  const user = await findUserForAuthByPhone(db, phoneNormalized);
  if (!user || user.is_active !== 1) {
    await incrementOtpChallengeAttempts(db, challenge.id, maxAttempts);
    throw new AuthServiceError('INVALID_OTP', 'Invalid or expired verification code.', 401);
  }

  const userRoles = await findUserRolesByUserId(db, user.id);

  let activeRole = null;
  if (portal) {
    const resolvedRole = resolveRoleForPortal(portal, userRoles);
    if (!resolvedRole) {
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

  if (batchResults?.[0]?.meta?.changes !== 1) {
    await revokeSessionById(db, sessionId, nowIso(nowDate));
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
  const currentIso = nowIso(nowDate);
  const auditStatement = createAuditOutboxStatement(identityDb, {
    actorUserId: actorSession.userId,
    action: 'REVOKE',
    entityType: 'SESSION',
    entityId: targetUserId,
    newValues: { revokedAllActiveSessions: true, targetUserId },
    ipAddress: clientIp,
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
 *   userAgent: string | null,
 *   clientIp: string,
 *   nowDate?: Date,
 * }} params
 */
export async function studentPasswordLoginService(
  workerEnv,
  { classId, rollNumber, password, userAgent, clientIp, nowDate = new Date() }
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
  let passwordMatched = false;
  let initialPasswordHash = null;

  const dobPassword = formatDobPassword(studentMatch.date_of_birth);
  if (user.password_hash) {
    passwordMatched = await verifyPassword(password, user.password_hash);
  } else if (dobPassword && password === dobPassword) {
    passwordMatched = true;
    initialPasswordHash = await hashPassword(dobPassword);
  }

  if (!passwordMatched) {
    const nextAttempts = Number(user.failed_login_attempts ?? 0) + 1;
    const lockedUntil =
      nextAttempts >= MAX_PASSWORD_FAILURES ? addMinutesIso(PASSWORD_LOCKOUT_MINUTES, nowDate) : null;
    await recordFailedPasswordAttempt(dbIdentity, {
      userId: user.id,
      nextAttempts,
      lockedUntil,
      nowIso: currentIso,
    });
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Invalid class, roll number, or password.', 401);
  }

  const sessionId = crypto.randomUUID();
  const rawSessionToken = generateSessionToken();
  const tokenHash = await hashSessionToken(rawSessionToken);
  const sessionExpiresAt = addDaysIso(SESSION_MAX_AGE_SECONDS / 86_400, nowDate);
  const activeRole = 'STUDENT';

  await resetPasswordAttemptsAndCreateSessionBatch(dbIdentity, {
    userId: user.id,
    initialPasswordHash,
    nowIso: currentIso,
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
 * Admin-initiated student password set/reset (either to a custom password or back to DOB `YYYY-MM-DD`).
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {{ userId: string }} actorSession
 * @param {string} studentId
 * @param {{ password?: string, resetToDob?: boolean }} input
 * @param {{ clientIp: string, requestId: string }} meta
 */
export async function setStudentPasswordService(
  workerEnv,
  actorSession,
  studentId,
  input,
  meta
) {
  const dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);

  const student = await dbStudents
    .prepare('SELECT id, user_id, date_of_birth, full_name FROM students WHERE id = ? LIMIT 1')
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
  const auditStatement = createAuditOutboxStatement(dbIdentity, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'USER_PASSWORD',
    entityId: student.user_id,
    newValues: { studentId, resetToDob: Boolean(input.resetToDob) },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: currentIso,
  });

  await updateUserPasswordWithAuditBatch(dbIdentity, {
    userId: student.user_id,
    passwordHash,
    nowIso: currentIso,
    auditStatement,
  });

  return {
    studentId,
    userId: student.user_id,
    resetToDob: Boolean(input.resetToDob),
  };
}
