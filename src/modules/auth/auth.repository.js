import { nowIso } from '@/lib/dates/format';
import { sortRolesCanonically } from '@/lib/portals';

/**
 * Direct Cloudflare D1 (`DB_IDENTITY`) repository for WhatsApp OTP challenges and sessions.
 */

/**
 * Count OTP requests from `requestIp` created at or after `sinceIso`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} requestIp
 * @param {string} sinceIso
 * @returns {Promise<number>}
 */
export async function countRecentOtpRequestsByIp(db, requestIp, sinceIso) {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS recent_count
       FROM otp_challenges
       WHERE request_ip = ?
         AND created_at >= ?`
    )
    .bind(requestIp, sinceIso)
    .first();

  return Number(row?.recent_count ?? 0);
}

/**
 * Return the most recent OTP challenge created for `phoneNormalized` (for cooldown checks).
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} phoneNormalized
 */
export async function findLatestOtpChallengeByPhone(db, phoneNormalized) {
  return await db
    .prepare(
      `SELECT id, created_at
       FROM otp_challenges
       WHERE phone_normalized = ?
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .bind(phoneNormalized)
    .first();
}

/**
 * Return the most recent unconsumed OTP challenge for `phoneNormalized`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} phoneNormalized
 */
export async function findLatestPendingOtpChallengeByPhone(db, phoneNormalized) {
  return await db
    .prepare(
      `SELECT id, phone_normalized, otp_hash, expires_at, attempts, consumed_at, delivery_status, created_at
       FROM otp_challenges
       WHERE phone_normalized = ?
         AND consumed_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .bind(phoneNormalized)
    .first();
}

/**
 * Atomically insert a newly created OTP challenge while enforcing per-IP hourly and
 * per-phone cooldown limits in SQL. Prior unconsumed OTPs are invalidated once delivery completes.
 * When `skipRateLimitGuard` is `true`, inserts directly into `otp_challenges` (`PENDING`)
 * assuming `auth_rate_limits` and `otp_rate_limits` have already enforced throttling atomically.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{
 *   id: string,
 *   phoneNormalized: string,
 *   otpHash: string,
 *   expiresAt: string,
 *   requestIp: string | null,
 *   createdAt: string,
 *   oneHourAgoIso?: string,
 *   maxPerHourIp?: number,
 *   cooldownSinceIso?: string,
 *   skipRateLimitGuard?: boolean,
 * }} challenge
 */
export async function insertOtpChallenge(db, challenge) {
  const requestIp = challenge.requestIp ?? null;

  if (challenge.skipRateLimitGuard === true) {
    return await db
      .prepare(
        `INSERT INTO otp_challenges (
          id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
          delivery_status, request_ip, provider_job_id, created_at
        )
        VALUES (?, ?, ?, ?, 0, NULL, 'PENDING', ?, NULL, ?)`
      )
      .bind(
        challenge.id,
        challenge.phoneNormalized,
        challenge.otpHash,
        challenge.expiresAt,
        requestIp,
        challenge.createdAt
      )
      .run();
  }

  const createdMs = Date.parse(challenge.createdAt) || Date.now();
  const oneHourAgoIso = challenge.oneHourAgoIso ?? new Date(createdMs - 3600_000).toISOString();
  const cooldownSinceIso = challenge.cooldownSinceIso ?? new Date(createdMs - 60_000).toISOString();
  const maxPerHourIp = challenge.maxPerHourIp ?? 5;

  return await db
    .prepare(
      `INSERT INTO otp_challenges (
        id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
        delivery_status, request_ip, provider_job_id, created_at
      )
      SELECT ?, ?, ?, ?, 0, NULL, 'PENDING', ?, NULL, ?
      WHERE (? IS NULL OR (
        SELECT COUNT(*)
        FROM otp_challenges
        WHERE request_ip = ?
          AND created_at >= ?
      ) < ?)
      AND NOT EXISTS (
        SELECT 1
        FROM otp_challenges
        WHERE phone_normalized = ?
          AND created_at > ?
      )`
    )
    .bind(
      challenge.id,
      challenge.phoneNormalized,
      challenge.otpHash,
      challenge.expiresAt,
      requestIp,
      challenge.createdAt,
      requestIp,
      requestIp,
      oneHourAgoIso,
      maxPerHourIp,
      challenge.phoneNormalized,
      cooldownSinceIso
    )
    .run();
}

/**
 * Atomically update challenge delivery outcome and invalidate prior unconsumed OTPs for the phone
 * created at or before this challenge (never killing a newer challenge).
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{
 *   challengeId: string,
 *   phoneNormalized: string,
 *   deliveryStatus: 'DELIVERED' | 'FAILED',
 *   providerJobId: string | null,
 *   nowIso: string,
 * }} params
 */
export async function completeOtpChallengeOutcome(
  db,
  { challengeId, phoneNormalized, deliveryStatus, providerJobId, nowIso: completedAtIso }
) {
  return await db.batch([
    db
      .prepare(
        `UPDATE otp_challenges
         SET delivery_status = ?, provider_job_id = ?
         WHERE id = ?`
      )
      .bind(deliveryStatus, providerJobId ?? null, challengeId),
    db
      .prepare(
        `UPDATE otp_challenges
         SET consumed_at = ?
         WHERE phone_normalized = ?
           AND id != ?
           AND consumed_at IS NULL
           AND created_at <= (SELECT created_at FROM otp_challenges WHERE id = ?)`
      )
      .bind(completedAtIso, phoneNormalized, challengeId, challengeId),
  ]);
}

/**
 * Remove an unsent pending OTP challenge after a confirmed upstream provider outage so
 * the caller's cooldown and hourly IP limit are not burned when nothing was dispatched.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} challengeId
 */
export async function deleteOtpChallengeById(db, challengeId) {
  return await db
    .prepare(
      `DELETE FROM otp_challenges
       WHERE id = ?
         AND delivery_status = 'PENDING'
         AND consumed_at IS NULL`
    )
    .bind(challengeId)
    .run();
}

/**
 * Atomically record and enforce a sliding-window per-IP rate limit in `DB_IDENTITY.auth_rate_limits`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{ id?: string | null, scope: string, ipAddress: string, sinceIso: string, maxRequests: number, createdAt: string }} params
 */
export async function consumeIpRateLimitAttempt(
  db,
  { id = null, scope, ipAddress, sinceIso, maxRequests, createdAt }
) {
  const rowId = id || crypto.randomUUID();
  return await db
    .prepare(
      `INSERT INTO auth_rate_limits (id, scope, ip_address, created_at)
       SELECT ?, ?, ?, ?
       WHERE (
         SELECT COUNT(*)
         FROM auth_rate_limits
         WHERE scope = ?
           AND ip_address = ?
           AND created_at >= ?
       ) < ?`
    )
    .bind(
      rowId,
      scope,
      ipAddress,
      createdAt,
      scope,
      ipAddress,
      sinceIso,
      maxRequests
    )
    .run();
}

/**
 * Delete a single IP rate-limit row by ID (e.g. refund when blocked by per-phone cooldown/cap).
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} id
 */
export async function deleteIpRateLimitById(db, id) {
  return await db
    .prepare(
      `DELETE FROM auth_rate_limits
       WHERE id = ?`
    )
    .bind(id)
    .run();
}

/**
 * Atomically enforce per-phone cooldown plus rolling hourly and daily OTP request caps
 * in `DB_IDENTITY.otp_rate_limits` using a keyed HMAC-SHA-256 phone hash.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{
 *   id: string,
 *   phoneHash: string,
 *   nowIso: string,
 *   cooldownSinceIso: string,
 *   hourSinceIso: string,
 *   daySinceIso: string,
 *   maxPerHour: number,
 *   maxPerDay: number,
 * }} params
 * @returns {Promise<boolean>}
 */
export async function consumeOtpPhoneRateLimitAttempt(
  db,
  { id, phoneHash, nowIso, cooldownSinceIso, hourSinceIso, daySinceIso, maxPerHour, maxPerDay }
) {
  const res = await db
    .prepare(
      `INSERT INTO otp_rate_limits (id, phone_hash, created_at)
       SELECT ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1
         FROM otp_rate_limits
         WHERE phone_hash = ?
           AND created_at >= ?
       )
       AND (
         SELECT COUNT(*)
         FROM otp_rate_limits
         WHERE phone_hash = ?
           AND created_at >= ?
       ) < ?
       AND (
         SELECT COUNT(*)
         FROM otp_rate_limits
         WHERE phone_hash = ?
           AND created_at >= ?
       ) < ?`
    )
    .bind(
      id,
      phoneHash,
      nowIso,
      phoneHash,
      cooldownSinceIso,
      phoneHash,
      hourSinceIso,
      maxPerHour,
      phoneHash,
      daySinceIso,
      maxPerDay
    )
    .run();

  return Boolean(res?.meta?.changes === 1);
}

/**
 * Return the most recent OTP rate-limit timestamp for a keyed HMAC phone hash.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} phoneHash
 * @returns {Promise<{ created_at: string } | null>}
 */
export async function findLatestOtpPhoneRateLimit(db, phoneHash) {
  return await db
    .prepare(
      `SELECT created_at
       FROM otp_rate_limits
       WHERE phone_hash = ?
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .bind(phoneHash)
    .first();
}

/**
 * Delete a single OTP phone rate-limit row by ID (e.g. rollback on confirmed upstream outage).
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} id
 */
export async function deleteOtpPhoneRateLimitById(db, id) {
  return await db
    .prepare(
      `DELETE FROM otp_rate_limits
       WHERE id = ?`
    )
    .bind(id)
    .run();
}

/**
 * Purge OTP phone rate-limit rows older than `cutoffIso`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} cutoffIso
 */
export async function purgeExpiredOtpRateLimits(db, cutoffIso) {
  return await db
    .prepare(
      `DELETE FROM otp_rate_limits
       WHERE created_at < ?`
    )
    .bind(cutoffIso)
    .run();
}

/**
 * Update OTP challenge delivery outcome and optional provider job identifier.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} challengeId
 * @param {'PENDING' | 'DELIVERED' | 'FAILED'} deliveryStatus
 * @param {string | null} providerJobId
 */
export async function updateOtpChallengeDelivery(db, challengeId, deliveryStatus, providerJobId) {
  return await db
    .prepare(
      `UPDATE otp_challenges
       SET delivery_status = ?, provider_job_id = ?
       WHERE id = ?`
    )
    .bind(deliveryStatus, providerJobId ?? null, challengeId)
    .run();
}

/**
 * Increment failed attempt counter on an OTP challenge (`attempts < maxAttempts`).
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} challengeId
 * @param {number} maxAttempts
 */
export async function incrementOtpChallengeAttempts(db, challengeId, maxAttempts) {
  return await db
    .prepare(
      `UPDATE otp_challenges
       SET attempts = attempts + 1
       WHERE id = ?
         AND attempts < ?`
    )
    .bind(challengeId, maxAttempts)
    .run();
}

/**
 * Lookup user account status by normalized E.164 phone.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} phoneNormalized
 */
export async function findUserForAuthByPhone(db, phoneNormalized) {
  return await db
    .prepare(
      `SELECT id, phone_normalized, email, is_active
       FROM users
       WHERE phone_normalized = ?
       LIMIT 1`
    )
    .bind(phoneNormalized)
    .first();
}

/**
 * Return canonically sorted assigned role names for `userId` from `DB_IDENTITY`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} identityDb
 * @param {string} userId
 * @returns {Promise<string[]>}
 */
export async function findUserRolesByUserId(identityDb, userId) {
  const { results } = await identityDb
    .prepare(
      `SELECT r.name AS role_name
       FROM user_roles ur
       INNER JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = ?`
    )
    .bind(userId)
    .all();

  const rawRoles = (results || []).map((row) => row.role_name).filter(Boolean);
  return sortRolesCanonically(rawRoles);
}

/**
 * Atomically mark the OTP challenge as consumed and create a new active session.
 * Guards against race-condition replays via `WHERE consumed_at IS NULL AND attempts < ? AND expires_at > ?`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{
 *   challengeId: string,
 *   nowIso: string,
 *   maxAttempts: number,
 *   session: {
 *     id: string,
 *     userId: string,
 *     tokenHash: string,
 *     activeRole?: string | null,
 *     expiresAt: string,
 *     userAgent: string | null,
 *     ipAddress: string | null,
 *   }
 * }} params
 */
export async function consumeOtpAndCreateSessionBatch(db, { challengeId, nowIso, maxAttempts, session }) {
  const activeRole = session.activeRole ?? null;
  const roleExistsSql =
    activeRole !== null
      ? `EXISTS (
           SELECT 1
           FROM user_roles ur
           INNER JOIN roles r ON r.id = ur.role_id
           WHERE ur.user_id = ?
             AND r.name = ?
         )`
      : `EXISTS (
           SELECT 1
           FROM user_roles ur
           WHERE ur.user_id = ?
         )`;
  const accountGuardSql = `EXISTS (
           SELECT 1
           FROM users u
           WHERE u.id = ?
             AND u.is_active = 1
         )
         AND ${roleExistsSql}`;
  const accountGuardBinds =
    activeRole !== null ? [session.userId, session.userId, activeRole] : [session.userId, session.userId];

  return await db.batch([
    db
      .prepare(
        `UPDATE otp_challenges
         SET consumed_at = ?
         WHERE id = ?
           AND consumed_at IS NULL
           AND attempts < ?
           AND expires_at > ?
           AND ${accountGuardSql}`
      )
      .bind(nowIso, challengeId, maxAttempts, nowIso, ...accountGuardBinds),
    db
      .prepare(
        `INSERT INTO sessions (
          id, user_id, token_hash, active_role, expires_at, revoked_at, user_agent, ip_address, created_at
        )
        SELECT ?, ?, ?, ?, ?, NULL, ?, ?, ?
        WHERE changes() = 1
          AND ${accountGuardSql}`
      )
      .bind(
        session.id,
        session.userId,
        session.tokenHash,
        activeRole,
        session.expiresAt,
        session.userAgent ?? null,
        session.ipAddress ?? null,
        nowIso,
        ...accountGuardBinds
      ),
    db
      .prepare(
        `UPDATE otp_challenges
         SET consumed_at = ?
         WHERE phone_normalized = (SELECT phone_normalized FROM otp_challenges WHERE id = ?)
           AND id != ?
           AND consumed_at IS NULL
           AND changes() = 1`
      )
      .bind(nowIso, challengeId, challengeId),
  ]);
}

/**
 * Hydrate an active, unrevoked, unexpired identity session context with roles from `DB_IDENTITY`.
 * Linked domain profile IDs are hydrated separately via `hydrateUserProfiles`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} identityDb
 * @param {string} tokenHash
 * @param {string} nowIso
 */
export async function findActiveSessionByTokenHash(identityDb, tokenHash, nowIso) {
  const row = await identityDb
    .prepare(
      `SELECT
         s.id AS session_id,
         s.user_id,
         s.active_role,
         s.expires_at,
         u.phone_normalized,
         u.email,
         u.is_active,
         u.must_change_password,
         GROUP_CONCAT(r.name) AS role_names
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       WHERE s.token_hash = ?
         AND s.revoked_at IS NULL
         AND s.expires_at > ?
         AND u.is_active = 1
       GROUP BY s.id`
    )
    .bind(tokenHash, nowIso)
    .first();

  if (!row) {
    return null;
  }

  const rawRoles =
    typeof row.role_names === 'string' && row.role_names.length > 0
      ? row.role_names.split(',').filter(Boolean)
      : [];
  const assignedRoles = sortRolesCanonically(rawRoles);

  return {
    sessionId: row.session_id,
    userId: row.user_id,
    activeRole: row.active_role ?? null,
    expiresAt: row.expires_at,
    phoneNormalized: row.phone_normalized,
    email: row.email ?? null,
    isActive: row.is_active === 1,
    mustChangePassword: Boolean(row.must_change_password),
    assignedRoles,
    roles: assignedRoles,
  };
}

/**
 * Update `active_role` on an unrevoked, unexpired session in `DB_IDENTITY`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} identityDb
 * @param {string} sessionId
 * @param {string | null} activeRole
 * @param {string} [currentIso]
 */
export async function updateSessionActiveRole(identityDb, sessionId, activeRole, currentIso = nowIso()) {
  return await identityDb
    .prepare(
      `UPDATE sessions
       SET active_role = ?
       WHERE id = ?
         AND revoked_at IS NULL
         AND expires_at > ?`
    )
    .bind(activeRole ?? null, sessionId, currentIso)
    .run();
}

/**
 * Revoke a single session by ID (`logout` or rollback compensation).
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} sessionId
 * @param {string} nowIso
 */
export async function revokeSessionById(db, sessionId, nowIso) {
  return await db
    .prepare(
      `UPDATE sessions
       SET revoked_at = ?
       WHERE id = ?
         AND revoked_at IS NULL`
    )
    .bind(nowIso, sessionId)
    .run();
}

/**
 * Atomically revoke all active sessions for a user and write an audit log statement.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{ targetUserId: string, nowIso: string, auditStatement: unknown }} params
 */
export async function revokeAllSessionsForUserBatch(db, { targetUserId, nowIso, auditStatement }) {
  return await db.batch([
    db
      .prepare(
        `UPDATE sessions
         SET revoked_at = ?
         WHERE user_id = ?
           AND revoked_at IS NULL`
      )
      .bind(nowIso, targetUserId),
    auditStatement,
  ]);
}

/**
 * Look up user authentication and password-lockout fields by user ID.
 *
 * @param {import('@cloudflare/workers-types').D1Database} identityDb
 * @param {string} userId
 */
export async function findUserPasswordAuthById(identityDb, userId) {
  return await identityDb
    .prepare(
      `SELECT id, phone_normalized, email, is_active, password_hash, must_change_password, student_setup_hash, student_setup_expires_at, failed_login_attempts, locked_until
       FROM users
       WHERE id = ?
       LIMIT 1`
    )
    .bind(userId)
    .first();
}

const ACTIVE_STUDENT_ACCOUNT = `
  is_active = 1 AND EXISTS (
    SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
    WHERE ur.user_id = users.id AND r.name = 'STUDENT'
  )`;

/** Record a failure against the same credential version using D1's current counter. */
export async function recordFailedPasswordAttempt(
  db,
  { userId, passwordHash, setupHash, maxAttempts, lockedUntil, nowIso }
) {
  return await db.prepare(
    `UPDATE users SET
       locked_until = CASE WHEN (CASE WHEN locked_until IS NULL THEN failed_login_attempts ELSE 0 END) + 1 >= ?
                           THEN ? ELSE NULL END,
       failed_login_attempts = (CASE WHEN locked_until IS NULL THEN failed_login_attempts ELSE 0 END) + 1
     WHERE id = ? AND password_hash IS ? AND student_setup_hash IS ?
       AND (locked_until IS NULL OR locked_until <= ?)`
  ).bind(maxAttempts, lockedUntil, userId, passwordHash, setupHash, nowIso).run();
}

/** Consume a setup code or verify the current password version and create a session atomically. */
export async function resetPasswordAttemptsAndCreateSessionBatch(
  db,
  { userId, passwordHash, setupHash, nextPasswordHash, nowIso, session, auditStatement }
) {
  const update = setupHash
    ? db.prepare(
        `UPDATE users
         SET password_hash = ?, must_change_password = 0, student_setup_hash = NULL, student_setup_expires_at = NULL,
             failed_login_attempts = 0, locked_until = NULL, updated_at = ?
         WHERE id = ? AND student_setup_hash = ? AND student_setup_expires_at > ?
           AND (locked_until IS NULL OR locked_until <= ?) AND ${ACTIVE_STUDENT_ACCOUNT}`
      ).bind(nextPasswordHash, nowIso, userId, setupHash, nowIso, nowIso)
    : db.prepare(
        `UPDATE users SET failed_login_attempts = 0, locked_until = NULL
         WHERE id = ? AND password_hash = ? AND student_setup_hash IS NULL
           AND (locked_until IS NULL OR locked_until <= ?) AND ${ACTIVE_STUDENT_ACCOUNT}`
      ).bind(userId, passwordHash, nowIso);

  const insertSession = db.prepare(
    `INSERT INTO sessions (
       id, user_id, token_hash, active_role, expires_at, revoked_at, user_agent, ip_address, created_at
     ) SELECT ?, ?, ?, 'STUDENT', ?, NULL, ?, ?, ? WHERE changes() = 1`
  ).bind(session.id, userId, session.tokenHash, session.expiresAt, session.userAgent, session.ipAddress, nowIso);

  return await db.batch(auditStatement ? [update, insertSession, auditStatement] : [update, insertSession]);
}

/** Replace the student's password credential and revoke student sessions before sharing a setup code. */
export async function issueStudentSetupBatch(db, { userId, setupHash, expiresAt, nowIso, auditStatement }) {
  return await db.batch([
    db.prepare(
      `UPDATE users
       SET password_hash = NULL, must_change_password = 0, student_setup_hash = ?, student_setup_expires_at = ?,
           failed_login_attempts = 0, locked_until = NULL, updated_at = ?
       WHERE id = ? AND ${ACTIVE_STUDENT_ACCOUNT}`
    ).bind(setupHash, expiresAt, nowIso, userId),
    auditStatement,
    db.prepare(
      `UPDATE sessions SET revoked_at = ?
       WHERE user_id = ? AND revoked_at IS NULL AND (active_role = 'STUDENT' OR active_role IS NULL)
         AND changes() = 1`
    ).bind(nowIso, userId),
  ]);
}

/**
 * Atomically reset a student password (admin action), clear recovery codes/lockouts,
 * write the audit_outbox statement (caller should build with `onlyIfChanged: true`),
 * and revoke all active `STUDENT` sessions.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{
 *   userId: string,
 *   passwordHash: string,
 *   mustChangePassword?: number | boolean,
 *   nowIso: string,
 *   auditStatement?: unknown,
 * }} params
 */
export async function adminResetStudentPasswordBatch(
  db,
  { userId, passwordHash, mustChangePassword = 1, nowIso: updatedAtIso, auditStatement }
) {
  const mustChangeFlag = mustChangePassword ? 1 : 0;
  const statements = [
    db
      .prepare(
        `UPDATE users
         SET password_hash = ?, must_change_password = ?, student_setup_hash = NULL,
             student_setup_expires_at = NULL, failed_login_attempts = 0, locked_until = NULL,
             updated_at = ?
         WHERE id = ? AND ${ACTIVE_STUDENT_ACCOUNT}`
      )
      .bind(passwordHash, mustChangeFlag, updatedAtIso, userId),
  ];

  if (auditStatement) {
    statements.push(auditStatement);
  }

  statements.push(
    db
      .prepare(
        `UPDATE sessions SET revoked_at = ?
         WHERE user_id = ? AND revoked_at IS NULL AND (active_role = 'STUDENT' OR active_role IS NULL)
           AND changes() = 1`
      )
      .bind(updatedAtIso, userId)
  );

  return await db.batch(statements);
}

/**
 * Count recovery codes issued for a student user at or after `sinceIso` using `audit_outbox`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} userId
 * @param {string} sinceIso
 * @returns {Promise<number>}
 */
export async function countRecentStudentSetupIssues(db, userId, sinceIso) {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS recent_count
       FROM audit_outbox
       WHERE entity_type = 'USER_PASSWORD'
         AND entity_id = ?
         AND action = 'UPDATE'
         AND created_at >= ?
         AND new_values LIKE '%"setupIssued":true%'`
    )
    .bind(userId, sinceIso)
    .first();

  return Number(row?.recent_count ?? 0);
}

/**
 * Atomically change a student's own password, clear `must_change_password` and lockouts,
 * write the audit_outbox statement (`onlyIfChanged: true`), and revoke all OTHER active
 * `STUDENT` sessions while preserving `currentSessionId` when supplied.
 *
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{
 *   userId: string,
 *   currentSessionId?: string | null,
 *   newHash: string,
 *   nowIso: string,
 *   auditStatement?: unknown,
 * }} params
 */
export async function changeStudentPasswordBatch(
  db,
  { userId, currentSessionId = null, newHash, nowIso: updatedAtIso, auditStatement }
) {
  const statements = [
    db
      .prepare(
        `UPDATE users
         SET password_hash = ?, must_change_password = 0, failed_login_attempts = 0,
             locked_until = NULL, updated_at = ?
         WHERE id = ? AND is_active = 1 AND password_hash IS NOT NULL AND student_setup_hash IS NULL`
      )
      .bind(newHash, updatedAtIso, userId),
  ];

  if (auditStatement) {
    statements.push(auditStatement);
  }

  statements.push(
    currentSessionId
      ? db
          .prepare(
            `UPDATE sessions SET revoked_at = ?
             WHERE user_id = ? AND revoked_at IS NULL
               AND (active_role = 'STUDENT' OR active_role IS NULL)
               AND id != ?
               AND changes() = 1`
          )
          .bind(updatedAtIso, userId, currentSessionId)
      : db
          .prepare(
            `UPDATE sessions SET revoked_at = ?
             WHERE user_id = ? AND revoked_at IS NULL
               AND (active_role = 'STUDENT' OR active_role IS NULL)
               AND changes() = 1`
          )
          .bind(updatedAtIso, userId)
  );

  return await db.batch(statements);
}
