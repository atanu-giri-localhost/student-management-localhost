/**
 * Direct Cloudflare D1 (`DB_STUDENTS`) repository for `admission_queries`,
 * `admission_query_rate_limits`, and `admission_query_otp_challenges`.
 */

function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

/**
 * Atomically check a single sliding window and consume one rate-limit slot.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   id: string,
 *   bucketType: 'IP' | 'PHONE',
 *   keyHash: string,
 *   windowStartIso: string,
 *   maxCount: number,
 *   nowIso: string,
 * }} params
 * @returns {Promise<boolean>}
 */
export async function consumeRateLimitSlot({
  db,
  id,
  bucketType,
  keyHash,
  windowStartIso,
  maxCount,
  nowIso,
}) {
  const result = await db
    .prepare(
      `INSERT INTO admission_query_rate_limits (id, bucket_type, key_hash, created_at)
       SELECT ?, ?, ?, ?
       WHERE (
         SELECT COUNT(*)
         FROM admission_query_rate_limits
         WHERE bucket_type = ?
           AND key_hash = ?
           AND created_at >= ?
       ) < ?`
    )
    .bind(id, bucketType, keyHash, nowIso, bucketType, keyHash, windowStartIso, maxCount)
    .run();

  return Number(result?.meta?.changes ?? 0) === 1;
}

/**
 * Atomically enforce two sliding windows (short burst/cooldown + long cap) while consuming
 * only ONE row in `admission_query_rate_limits`.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   id: string,
 *   bucketType: 'IP' | 'PHONE',
 *   keyHash: string,
 *   shortWindowStartIso: string,
 *   shortMaxCount: number,
 *   longWindowStartIso: string,
 *   longMaxCount: number,
 *   nowIso: string,
 * }} params
 * @returns {Promise<boolean>}
 */
export async function consumeDualWindowRateLimitSlot({
  db,
  id,
  bucketType,
  keyHash,
  shortWindowStartIso,
  shortMaxCount,
  longWindowStartIso,
  longMaxCount,
  nowIso,
}) {
  const result = await db
    .prepare(
      `INSERT INTO admission_query_rate_limits (id, bucket_type, key_hash, created_at)
       SELECT ?, ?, ?, ?
       WHERE (
         SELECT COUNT(*)
         FROM admission_query_rate_limits
         WHERE bucket_type = ?
           AND key_hash = ?
           AND created_at >= ?
       ) < ?
       AND (
         SELECT COUNT(*)
         FROM admission_query_rate_limits
         WHERE bucket_type = ?
           AND key_hash = ?
           AND created_at >= ?
       ) < ?`
    )
    .bind(
      id,
      bucketType,
      keyHash,
      nowIso,
      bucketType,
      keyHash,
      shortWindowStartIso,
      shortMaxCount,
      bucketType,
      keyHash,
      longWindowStartIso,
      longMaxCount
    )
    .run();

  return Number(result?.meta?.changes ?? 0) === 1;
}

/**
 * Fetch recent rate-limit timestamps (newest first) for computing accurate `Retry-After` headers.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   bucketType: 'IP' | 'PHONE',
 *   keyHash: string,
 *   sinceIso: string,
 *   limit?: number,
 * }} params
 * @returns {Promise<string[]>}
 */
export async function findRateLimitTimestamps({ db, bucketType, keyHash, sinceIso, limit = 10 }) {
  const safeLimit = Math.min(20, Math.max(1, Number(limit) || 10));
  const { results } = await db
    .prepare(
      `SELECT created_at
       FROM admission_query_rate_limits
       WHERE bucket_type = ?
         AND key_hash = ?
         AND created_at >= ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .bind(bucketType, keyHash, sinceIso, safeLimit)
    .all();

  return (results || [])
    .map((row) => (typeof row?.created_at === 'string' ? row.created_at : ''))
    .filter(Boolean);
}

/**
 * Release a previously consumed rate-limit slot (e.g. refunding an IP slot when rejected by phone limits).
 *
 * @param {{ db: import('@cloudflare/workers-types').D1Database, id: string }} params
 * @returns {Promise<boolean>}
 */
export async function releaseRateLimitSlot({ db, id }) {
  const result = await db
    .prepare('DELETE FROM admission_query_rate_limits WHERE id = ?')
    .bind(id)
    .run();

  return Number(result?.meta?.changes ?? 0) === 1;
}

/**
 * Insert a new pending WhatsApp OTP challenge into `admission_query_otp_challenges`.
 * Stores keyed HMAC hashes only — never plaintext phone numbers or OTP codes.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   record: {
 *     id: string,
 *     phoneHash: string,
 *     otpHash: string,
 *     expiresAt: string,
 *     maxAttempts: number,
 *     requestIpHash: string | null,
 *     createdAt: string,
 *   },
 * }} params
 * @returns {Promise<boolean>}
 */
export async function insertOtpChallenge({ db, record }) {
  const result = await db
    .prepare(
      `INSERT INTO admission_query_otp_challenges (
        id, phone_hash, otp_hash, expires_at, attempts, max_attempts,
        delivery_status, provider_job_id, request_ip_hash,
        consumed_at, invalidated_at, created_at
      ) VALUES (?, ?, ?, ?, 0, ?, 'PENDING', NULL, ?, NULL, NULL, ?)`
    )
    .bind(
      record.id,
      record.phoneHash,
      record.otpHash,
      record.expiresAt,
      record.maxAttempts,
      record.requestIpHash ?? null,
      record.createdAt
    )
    .run();

  return Number(result?.meta?.changes ?? 0) === 1;
}

/**
 * Look up an admission enquiry OTP challenge scoped strictly by `(id, phone_hash)`.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   id: string,
 *   phoneHash: string,
 * }} params
 */
export async function findOtpChallengeByIdAndPhone({ db, id, phoneHash }) {
  return await db
    .prepare(
      `SELECT
         id, phone_hash, otp_hash, expires_at, attempts, max_attempts,
         delivery_status, provider_job_id, request_ip_hash,
         consumed_at, invalidated_at, created_at
       FROM admission_query_otp_challenges
       WHERE id = ?
         AND phone_hash = ?
       LIMIT 1`
    )
    .bind(id, phoneHash)
    .first();
}

/**
 * Record WhatsApp OTP delivery status. When `DELIVERED` and `invalidateOlder` is true,
 * atomically updates the challenge row and invalidates older unconsumed challenges for
 * the same `phone_hash` inside a single `db.batch()`.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   challengeId: string,
 *   phoneHash: string,
 *   deliveryStatus: 'DELIVERED' | 'FAILED' | 'UNKNOWN',
 *   providerJobId?: string | null,
 *   nowIso: string,
 *   invalidateOlder?: boolean,
 * }} params
 * @returns {Promise<boolean>}
 */
export async function completeOtpChallengeDelivery({
  db,
  challengeId,
  phoneHash,
  deliveryStatus,
  providerJobId = null,
  nowIso,
  invalidateOlder = false,
}) {
  if (deliveryStatus === 'DELIVERED' && invalidateOlder) {
    const results = await db.batch([
      db
        .prepare(
          `UPDATE admission_query_otp_challenges
           SET delivery_status = ?,
               provider_job_id = ?
           WHERE id = ?
             AND phone_hash = ?`
        )
        .bind(deliveryStatus, providerJobId ?? null, challengeId, phoneHash),
      db
        .prepare(
          `UPDATE admission_query_otp_challenges
           SET invalidated_at = ?
           WHERE phone_hash = ?
             AND id != ?
             AND consumed_at IS NULL
             AND invalidated_at IS NULL
             AND created_at <= (
               SELECT created_at
               FROM admission_query_otp_challenges
               WHERE id = ?
                 AND phone_hash = ?
             )`
        )
        .bind(nowIso, phoneHash, challengeId, challengeId, phoneHash),
    ]);

    return Number(results?.[0]?.meta?.changes ?? 0) === 1;
  }

  const result = await db
    .prepare(
      `UPDATE admission_query_otp_challenges
       SET delivery_status = ?,
           provider_job_id = ?
       WHERE id = ?
         AND phone_hash = ?`
    )
    .bind(deliveryStatus, providerJobId ?? null, challengeId, phoneHash)
    .run();

  return Number(result?.meta?.changes ?? 0) === 1;
}

/**
 * Atomically increment failed OTP attempts (invalidating the challenge when
 * `attempts + 1 >= max_attempts`) and read back the updated attempt state.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   challengeId: string,
 *   phoneHash: string,
 *   nowIso: string,
 * }} params
 * @returns {Promise<{ updated: boolean, row: { attempts: number, max_attempts: number, invalidated_at: string | null } | null }>}
 */
export async function incrementOtpChallengeAttempt({ db, challengeId, phoneHash, nowIso }) {
  const results = await db.batch([
    db
      .prepare(
        `UPDATE admission_query_otp_challenges
         SET attempts = attempts + 1,
             invalidated_at = CASE WHEN attempts + 1 >= max_attempts THEN ? ELSE invalidated_at END
         WHERE id = ?
           AND phone_hash = ?
           AND consumed_at IS NULL
           AND invalidated_at IS NULL
           AND attempts < max_attempts`
      )
      .bind(nowIso, challengeId, phoneHash),
    db
      .prepare(
        `SELECT attempts, max_attempts, invalidated_at
         FROM admission_query_otp_challenges
         WHERE id = ?
           AND phone_hash = ?
         LIMIT 1`
      )
      .bind(challengeId, phoneHash),
  ]);

  return {
    updated: Number(results?.[0]?.meta?.changes ?? 0) === 1,
    row: results?.[1]?.results?.[0] ?? null,
  };
}

/**
 * Atomically consume a verified OTP challenge, claim the 1/hour successful-enquiry
 * phone slot, and insert the enquiry row using a single `db.batch()` with `EXISTS`
 * guards (never relying on SQLite `changes()` across batch statements).
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   challengeId: string,
 *   otpPhoneHash: string,
 *   enquiryPhoneKeyHash: string,
 *   enquiryRateLimitId: string,
 *   record: {
 *     id: string,
 *     referenceCode: string,
 *     parentName: string,
 *     studentName: string,
 *     targetClass: string,
 *     programType: string,
 *     phoneNormalized: string,
 *     message: string | null,
 *     status: string,
 *     ipHash: string | null,
 *     createdAt: string,
 *     updatedAt: string,
 *   },
 *   nowIso: string,
 *   enquiryWindowStartIso: string,
 * }} params
 * @returns {Promise<{ consumed: boolean, rateLimitAllowed: boolean, inserted: boolean }>}
 */
export async function consumeOtpAndInsertEnquiryBatch({
  db,
  challengeId,
  otpPhoneHash,
  enquiryPhoneKeyHash,
  enquiryRateLimitId,
  record,
  nowIso,
  enquiryWindowStartIso,
}) {
  const results = await db.batch([
    db
      .prepare(
        `UPDATE admission_query_otp_challenges
         SET consumed_at = ?
         WHERE id = ?
           AND phone_hash = ?
           AND delivery_status = 'DELIVERED'
           AND consumed_at IS NULL
           AND invalidated_at IS NULL
           AND attempts < max_attempts
           AND expires_at > ?`
      )
      .bind(nowIso, challengeId, otpPhoneHash, nowIso),
    db
      .prepare(
        `INSERT INTO admission_query_rate_limits (id, bucket_type, key_hash, created_at)
         SELECT ?, 'PHONE', ?, ?
         WHERE EXISTS (
           SELECT 1
           FROM admission_query_otp_challenges
           WHERE id = ?
             AND consumed_at = ?
         )
         AND (
           SELECT COUNT(*)
           FROM admission_query_rate_limits
           WHERE bucket_type = 'PHONE'
             AND key_hash = ?
             AND created_at >= ?
         ) < 1`
      )
      .bind(
        enquiryRateLimitId,
        enquiryPhoneKeyHash,
        nowIso,
        challengeId,
        nowIso,
        enquiryPhoneKeyHash,
        enquiryWindowStartIso
      ),
    db
      .prepare(
        `INSERT INTO admission_queries (
          id, reference_code, parent_name, student_name, target_class,
          program_type, phone_normalized, message, status, admin_notes,
          handled_by_user_id, ip_hash, created_at, updated_at
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?
        WHERE EXISTS (
          SELECT 1
          FROM admission_query_otp_challenges
          WHERE id = ?
            AND consumed_at = ?
        )
        AND EXISTS (
          SELECT 1
          FROM admission_query_rate_limits
          WHERE id = ?
        )`
      )
      .bind(
        record.id,
        record.referenceCode,
        record.parentName,
        record.studentName,
        record.targetClass,
        record.programType,
        record.phoneNormalized,
        record.message ?? null,
        record.status,
        record.ipHash ?? null,
        record.createdAt,
        record.updatedAt,
        challengeId,
        nowIso,
        enquiryRateLimitId
      ),
  ]);

  return {
    consumed: Number(results?.[0]?.meta?.changes ?? 0) === 1,
    rateLimitAllowed: Number(results?.[1]?.meta?.changes ?? 0) === 1,
    inserted: Number(results?.[2]?.meta?.changes ?? 0) === 1,
  };
}

/**
 * Insert a new public enquiry into `DB_STUDENTS.admission_queries`.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   record: {
 *     id: string,
 *     referenceCode: string,
 *     parentName: string,
 *     studentName: string,
 *     targetClass: string,
 *     programType: string,
 *     phoneNormalized: string,
 *     message: string | null,
 *     status: string,
 *     ipHash: string | null,
 *     createdAt: string,
 *     updatedAt: string,
 *   },
 * }} params
 */
export async function insertAdmissionQuery({ db, record }) {
  return await db
    .prepare(
      `INSERT INTO admission_queries (
        id, reference_code, parent_name, student_name, target_class,
        program_type, phone_normalized, message, status, admin_notes,
        handled_by_user_id, ip_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`
    )
    .bind(
      record.id,
      record.referenceCode,
      record.parentName,
      record.studentName,
      record.targetClass,
      record.programType,
      record.phoneNormalized,
      record.message ?? null,
      record.status,
      record.ipHash ?? null,
      record.createdAt,
      record.updatedAt
    )
    .run();
}

/**
 * List admission enquiries with bounded pagination, optional search/status filters,
 * and global status KPI counts in a single `DB_STUDENTS.batch(...)`.
 * Explicitly excludes `ip_hash`.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   search?: string,
 *   status?: string,
 *   page: number,
 *   pageSize: number,
 * }} params
 */
export async function listAdmissionQueries({ db, search, status, page, pageSize }) {
  const where = [];
  const params = [];

  if (status) {
    where.push('status = ?');
    params.push(status);
  }

  if (search) {
    const term = `%${escapeLikePattern(search)}%`;
    where.push(
      "(reference_code LIKE ? ESCAPE '\\' OR parent_name LIKE ? ESCAPE '\\' OR student_name LIKE ? ESCAPE '\\' OR phone_normalized LIKE ? ESCAPE '\\')"
    );
    params.push(term, term, term, term);
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const offset = (page - 1) * pageSize;

  const [countRes, rowsRes, statusCountsRes] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS total FROM admission_queries ${clause}`).bind(...params),
    db
      .prepare(
        `SELECT
           id, reference_code, parent_name, student_name, target_class,
           program_type, phone_normalized, message, status, admin_notes,
           handled_by_user_id, created_at, updated_at
         FROM admission_queries
         ${clause}
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, pageSize, offset),
    db.prepare('SELECT status, COUNT(*) AS cnt FROM admission_queries GROUP BY status'),
  ]);

  const counts = {
    total: 0,
    new: 0,
    contacted: 0,
    admitted: 0,
    closed: 0,
  };

  for (const row of statusCountsRes?.results || []) {
    const cnt = Number(row.cnt ?? 0);
    counts.total += cnt;
    if (row.status === 'NEW') counts.new = cnt;
    else if (row.status === 'CONTACTED') counts.contacted = cnt;
    else if (row.status === 'ADMITTED') counts.admitted = cnt;
    else if (row.status === 'CLOSED') counts.closed = cnt;
  }

  return {
    total: Number(countRes?.results?.[0]?.total ?? 0),
    items: rowsRes?.results || [],
    counts,
  };
}

/**
 * Fetch a single admission enquiry by ID, explicitly excluding `ip_hash`.
 *
 * @param {{ db: import('@cloudflare/workers-types').D1Database, id: string }} params
 */
export async function findAdmissionQueryById({ db, id }) {
  return await db
    .prepare(
      `SELECT
         id, reference_code, parent_name, student_name, target_class,
         program_type, phone_normalized, message, status, admin_notes,
         handled_by_user_id, created_at, updated_at
       FROM admission_queries
       WHERE id = ?
       LIMIT 1`
    )
    .bind(id)
    .first();
}

/**
 * Atomically update an admission enquiry and append an `audit_outbox` record.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   id: string,
 *   status: string,
 *   adminNotes: string | null,
 *   handledByUserId: string | null,
 *   updatedAt: string,
 *   auditStatement: unknown,
 * }} params
 * @returns {Promise<boolean>}
 */
export async function updateAdmissionQueryWithAudit({
  db,
  id,
  status,
  adminNotes,
  handledByUserId,
  updatedAt,
  auditStatement,
}) {
  const results = await db.batch([
    db
      .prepare(
        `UPDATE admission_queries
         SET status = ?,
             admin_notes = ?,
             handled_by_user_id = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .bind(status, adminNotes ?? null, handledByUserId ?? null, updatedAt, id),
    auditStatement,
  ]);

  return Number(results?.[0]?.meta?.changes ?? 0) === 1;
}

/**
 * Atomically delete an admission enquiry and append an `audit_outbox` record.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   id: string,
 *   auditStatement: unknown,
 * }} params
 * @returns {Promise<boolean>}
 */
export async function deleteAdmissionQueryWithAudit({ db, id, auditStatement }) {
  const results = await db.batch([
    db.prepare('DELETE FROM admission_queries WHERE id = ?').bind(id),
    auditStatement,
  ]);

  return Number(results?.[0]?.meta?.changes ?? 0) === 1;
}
