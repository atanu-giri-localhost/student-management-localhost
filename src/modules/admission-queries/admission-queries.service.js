import { bytesToHex } from '@/lib/auth/crypto';
import { getSessionSecret } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { nowIso } from '@/lib/dates/format';
import {
  toAdminAdmissionQueryDto,
  toPublicAdmissionQueryReceiptDto,
} from '@/modules/admission-queries/admission-queries.dto';
import {
  consumeDualWindowRateLimitSlot,
  deleteAdmissionQueryWithAudit,
  findAdmissionQueryById,
  findRateLimitTimestamps,
  insertAdmissionQuery,
  listAdmissionQueries,
  releaseRateLimitSlot,
  updateAdmissionQueryWithAudit,
} from '@/modules/admission-queries/admission-queries.repository';
import {
  generateReferenceCode,
  IP_BURST_MAX,
  IP_BURST_WINDOW_SECONDS,
  IP_HOURLY_MAX,
  IP_HOURLY_WINDOW_SECONDS,
  PHONE_COOLDOWN_SECONDS,
  PHONE_DAILY_MAX,
  PHONE_DAILY_WINDOW_SECONDS,
} from '@/modules/admission-queries/admission-queries.schemas';
import { createAuditOutboxStatement } from '@/modules/audit/audit.service';

const textEncoder = new TextEncoder();

export class AdmissionQueriesServiceError extends Error {
  /**
   * @param {string} code
   * @param {number} status
   * @param {string} message
   * @param {unknown[] | null} [details]
   * @param {{ retryAfterSeconds?: number } | null} [extra]
   */
  constructor(code, status, message, details = null, extra = null) {
    super(message);
    this.name = 'AdmissionQueriesServiceError';
    this.code = code;
    this.status = status;
    this.details = Array.isArray(details) ? details : [];
    this.extra = extra;
  }
}

function isUniqueConstraintError(error) {
  return error instanceof Error && error.message.includes('UNIQUE constraint failed');
}

/**
 * Compute a domain-separated keyed HMAC-SHA-256 hex digest (64 lowercase hex chars)
 * for privacy-preserving rate-limit and IP storage.
 *
 * @param {string} secret
 * @param {string} prefix
 * @param {string} rawValue
 * @returns {Promise<string>}
 */
export async function hashRateLimitKey(secret, prefix, rawValue) {
  if (!secret || typeof secret !== 'string' || secret.length < 16) {
    throw new Error('SESSION_SECRET must be configured with at least 16 characters.');
  }
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    textEncoder.encode(`${prefix}${rawValue}`)
  );
  return bytesToHex(signature);
}

function computeRetryAfterSeconds(
  timestampsDesc,
  { shortMax, shortWindowSeconds, longMax, longWindowSeconds },
  nowMs
) {
  const shortCutoffMs = nowMs - shortWindowSeconds * 1000;
  const longCutoffMs = nowMs - longWindowSeconds * 1000;

  const shortHitsMs = [];
  const longHitsMs = [];

  for (const ts of timestampsDesc) {
    const parsedMs = Date.parse(ts);
    if (!Number.isFinite(parsedMs)) continue;
    if (parsedMs >= longCutoffMs) {
      longHitsMs.push(parsedMs);
    }
    if (parsedMs >= shortCutoffMs) {
      shortHitsMs.push(parsedMs);
    }
  }

  if (longHitsMs.length >= longMax) {
    const blockingMs = longHitsMs[longMax - 1];
    return Math.min(
      longWindowSeconds,
      Math.max(1, Math.ceil((blockingMs + longWindowSeconds * 1000 - nowMs) / 1000))
    );
  }

  if (shortHitsMs.length >= shortMax) {
    const blockingMs = shortHitsMs[shortMax - 1];
    return Math.min(
      shortWindowSeconds,
      Math.max(1, Math.ceil((blockingMs + shortWindowSeconds * 1000 - nowMs) / 1000))
    );
  }

  return shortWindowSeconds;
}

/**
 * Process a public Admission Enquiry submission with honeypot sink,
 * keyed HMAC IP & phone sliding-window rate limits, and zero `audit_outbox` write.
 *
 * @param {{
 *   env: Record<string, unknown>,
 *   payload: {
 *     parentName: string,
 *     studentName: string,
 *     targetClass: string,
 *     programType: string,
 *     phone: string,
 *     message: string | null,
 *     website?: string,
 *   },
 *   clientIp?: string | null,
 *   requestId?: string | null,
 *   nowDate?: Date,
 * }} params
 */
export async function submitAdmissionQueryService({
  env,
  payload,
  clientIp = null,
  requestId = null,
  nowDate = new Date(),
}) {
  const currentIso = nowIso(nowDate);

  // 1. Silent honeypot sink (no rate-limit write, no D1 insert).
  if (typeof payload?.website === 'string' && payload.website.trim().length > 0) {
    return toPublicAdmissionQueryReceiptDto({
      referenceCode: generateReferenceCode(nowDate),
      status: 'NEW',
      receivedAt: currentIso,
    });
  }

  const db = getDomainDb(env, D1_BINDINGS.STUDENTS);

  let sessionSecret;
  try {
    sessionSecret = getSessionSecret(env);
  } catch {
    console.warn(
      JSON.stringify({
        level: 'WARN',
        event: 'ADMISSION_QUERY_SECRET_UNAVAILABLE',
        requestId: requestId ?? null,
      })
    );
    throw new AdmissionQueriesServiceError(
      'SERVICE_UNAVAILABLE',
      503,
      'Admission enquiry service is temporarily unavailable. Please try again later.'
    );
  }

  // 2. Keyed HMAC-SHA-256 digests (domain-separated).
  const ipHash = clientIp ? await hashRateLimitKey(sessionSecret, 'adm-ip:', clientIp) : null;
  const phoneHash = await hashRateLimitKey(sessionSecret, 'adm-phone:', payload.phone);

  const nowMs = nowDate.getTime();
  const ipBurstSinceIso = new Date(nowMs - IP_BURST_WINDOW_SECONDS * 1000).toISOString();
  const ipHourlySinceIso = new Date(nowMs - IP_HOURLY_WINDOW_SECONDS * 1000).toISOString();
  const phoneCooldownSinceIso = new Date(nowMs - PHONE_COOLDOWN_SECONDS * 1000).toISOString();
  const phoneDailySinceIso = new Date(nowMs - PHONE_DAILY_WINDOW_SECONDS * 1000).toISOString();

  // 3. Atomic single-slot IP dual-window rate limit (2/60s and 5/3600s).
  let ipRlId = null;
  if (ipHash) {
    ipRlId = crypto.randomUUID();
    const ipAllowed = await consumeDualWindowRateLimitSlot({
      db,
      id: ipRlId,
      bucketType: 'IP',
      keyHash: ipHash,
      shortWindowStartIso: ipBurstSinceIso,
      shortMaxCount: IP_BURST_MAX,
      longWindowStartIso: ipHourlySinceIso,
      longMaxCount: IP_HOURLY_MAX,
      nowIso: currentIso,
    });
    if (!ipAllowed) {
      const recentIpTimestamps = await findRateLimitTimestamps({
        db,
        bucketType: 'IP',
        keyHash: ipHash,
        sinceIso: ipHourlySinceIso,
        limit: IP_HOURLY_MAX,
      });
      const retryAfterSeconds = computeRetryAfterSeconds(
        recentIpTimestamps,
        {
          shortMax: IP_BURST_MAX,
          shortWindowSeconds: IP_BURST_WINDOW_SECONDS,
          longMax: IP_HOURLY_MAX,
          longWindowSeconds: IP_HOURLY_WINDOW_SECONDS,
        },
        nowMs
      );
      throw new AdmissionQueriesServiceError(
        'RATE_LIMITED',
        429,
        'Too many admission enquiries from this network. Please wait before trying again.',
        [],
        { retryAfterSeconds }
      );
    }
  }

  // 4. Atomic single-slot phone dual-window rate limit (1/60s cooldown and 3/24h daily cap).
  const phoneRlId = crypto.randomUUID();
  const phoneAllowed = await consumeDualWindowRateLimitSlot({
    db,
    id: phoneRlId,
    bucketType: 'PHONE',
    keyHash: phoneHash,
    shortWindowStartIso: phoneCooldownSinceIso,
    shortMaxCount: 1,
    longWindowStartIso: phoneDailySinceIso,
    longMaxCount: PHONE_DAILY_MAX,
    nowIso: currentIso,
  });
  if (!phoneAllowed) {
    if (ipRlId) {
      try {
        await releaseRateLimitSlot({ db, id: ipRlId });
      } catch {
        // Best-effort refund; still return the accurate 429 response.
      }
    }
    const recentPhoneTimestamps = await findRateLimitTimestamps({
      db,
      bucketType: 'PHONE',
      keyHash: phoneHash,
      sinceIso: phoneDailySinceIso,
      limit: PHONE_DAILY_MAX,
    });
    const retryAfterSeconds = computeRetryAfterSeconds(
      recentPhoneTimestamps,
      {
        shortMax: 1,
        shortWindowSeconds: PHONE_COOLDOWN_SECONDS,
        longMax: PHONE_DAILY_MAX,
        longWindowSeconds: PHONE_DAILY_WINDOW_SECONDS,
      },
      nowMs
    );
    const isCooldown = retryAfterSeconds <= PHONE_COOLDOWN_SECONDS;
    throw new AdmissionQueriesServiceError(
      'RATE_LIMITED',
      429,
      isCooldown
        ? `Please wait ${retryAfterSeconds} seconds before submitting another enquiry for this mobile number.`
        : 'Daily enquiry limit reached for this mobile number. Please contact the institute office or try again later.',
      [],
      { retryAfterSeconds }
    );
  }

  // 5. Persist enquiry without writing audit_outbox (public anonymous POST).
  const record = {
    id: crypto.randomUUID(),
    referenceCode: generateReferenceCode(nowDate),
    parentName: payload.parentName,
    studentName: payload.studentName,
    targetClass: payload.targetClass,
    programType: payload.programType,
    phoneNormalized: payload.phone,
    message: payload.message ?? null,
    status: 'NEW',
    ipHash,
    createdAt: currentIso,
    updatedAt: currentIso,
  };

  try {
    await insertAdmissionQuery({ db, record });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      record.referenceCode = generateReferenceCode(nowDate);
      await insertAdmissionQuery({ db, record });
    } else {
      throw error;
    }
  }

  return toPublicAdmissionQueryReceiptDto(record);
}

/**
 * List admission enquiries with global KPI counts for Super Admin triage.
 *
 * @param {{
 *   env: Record<string, unknown>,
 *   query: { page: number, pageSize: number, search?: string, status?: string },
 * }} params
 */
export async function listAdmissionQueriesService({ env, query }) {
  const db = getDomainDb(env, D1_BINDINGS.STUDENTS);
  const { total, items, counts } = await listAdmissionQueries({
    db,
    search: query.search,
    status: query.status,
    page: query.page,
    pageSize: query.pageSize,
  });

  return {
    total,
    items: items.map(toAdminAdmissionQueryDto),
    counts,
  };
}

/**
 * Update an admission enquiry's status and/or admin notes with atomic `audit_outbox` logging.
 *
 * @param {{
 *   env: Record<string, unknown>,
 *   id: string,
 *   payload: { status?: string, adminNotes?: string | null },
 *   actorSession: { userId?: string | null },
 *   clientIp?: string | null,
 *   requestId?: string | null,
 *   nowDate?: Date,
 * }} params
 */
export async function updateAdmissionQueryService({
  env,
  id,
  payload,
  actorSession,
  clientIp = null,
  requestId = null,
  nowDate = new Date(),
}) {
  const db = getDomainDb(env, D1_BINDINGS.STUDENTS);
  const existing = await findAdmissionQueryById({ db, id });
  if (!existing) {
    throw new AdmissionQueriesServiceError('NOT_FOUND', 404, 'Admission query not found.');
  }

  const nextStatus = payload.status !== undefined ? payload.status : existing.status;
  const nextAdminNotes =
    payload.adminNotes !== undefined ? payload.adminNotes : (existing.admin_notes ?? null);

  const changedFields = [];
  if (payload.status !== undefined && payload.status !== existing.status) {
    changedFields.push('status');
  }
  const adminNotesChanged =
    payload.adminNotes !== undefined && payload.adminNotes !== (existing.admin_notes ?? null);
  if (adminNotesChanged) {
    changedFields.push('adminNotes');
  }

  const updatedAt = nowIso(nowDate);
  const handledByUserId = actorSession?.userId ?? null;

  const auditStatement = createAuditOutboxStatement(db, {
    actorUserId: handledByUserId,
    action: 'UPDATE',
    entityType: 'admission_queries',
    entityId: id,
    oldValues: {
      referenceCode: existing.reference_code,
      status: existing.status,
    },
    newValues: {
      referenceCode: existing.reference_code,
      status: nextStatus,
      changedFields,
      adminNotesUpdated: adminNotesChanged,
    },
    ipAddress: clientIp,
    requestId,
    createdAt: updatedAt,
    onlyIfChanged: true,
  });

  const updated = await updateAdmissionQueryWithAudit({
    db,
    id,
    status: nextStatus,
    adminNotes: nextAdminNotes,
    handledByUserId,
    updatedAt,
    auditStatement,
  });

  if (!updated) {
    throw new AdmissionQueriesServiceError('NOT_FOUND', 404, 'Admission query not found.');
  }

  return toAdminAdmissionQueryDto({
    ...existing,
    status: nextStatus,
    admin_notes: nextAdminNotes,
    handled_by_user_id: handledByUserId,
    updated_at: updatedAt,
  });
}

/**
 * Permanently delete an admission enquiry with atomic `audit_outbox` logging.
 *
 * @param {{
 *   env: Record<string, unknown>,
 *   id: string,
 *   actorSession: { userId?: string | null },
 *   clientIp?: string | null,
 *   requestId?: string | null,
 *   nowDate?: Date,
 * }} params
 */
export async function deleteAdmissionQueryService({
  env,
  id,
  actorSession,
  clientIp = null,
  requestId = null,
  nowDate = new Date(),
}) {
  const db = getDomainDb(env, D1_BINDINGS.STUDENTS);
  const existing = await findAdmissionQueryById({ db, id });
  if (!existing) {
    throw new AdmissionQueriesServiceError('NOT_FOUND', 404, 'Admission query not found.');
  }

  const auditStatement = createAuditOutboxStatement(db, {
    actorUserId: actorSession?.userId ?? null,
    action: 'DELETE',
    entityType: 'admission_queries',
    entityId: id,
    oldValues: {
      referenceCode: existing.reference_code,
      status: existing.status,
    },
    newValues: null,
    ipAddress: clientIp,
    requestId,
    createdAt: nowIso(nowDate),
    onlyIfChanged: true,
  });

  const deleted = await deleteAdmissionQueryWithAudit({ db, id, auditStatement });
  if (!deleted) {
    throw new AdmissionQueriesServiceError('NOT_FOUND', 404, 'Admission query not found.');
  }

  return { id, deleted: true };
}
