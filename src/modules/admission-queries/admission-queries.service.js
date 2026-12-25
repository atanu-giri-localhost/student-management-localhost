import {
  bytesToHex,
  generateOtpCode,
  hashOtp,
  timingSafeEqualHex,
} from '@/lib/auth/crypto';
import { getSessionSecret } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { addMinutesIso, isExpiredIso, nowIso } from '@/lib/dates/format';
import { createWhatsAppProvider } from '@/lib/whatsapp/provider';
import {
  toAdminAdmissionQueryDto,
  toPublicAdmissionQueryReceiptDto,
} from '@/modules/admission-queries/admission-queries.dto';
import {
  completeOtpChallengeDelivery,
  consumeDualWindowRateLimitSlot,
  consumeOtpAndInsertEnquiryBatch,
  consumeRateLimitSlot,
  deleteAdmissionQueryWithAudit,
  findAdmissionQueryById,
  findOtpChallengeByIdAndPhone,
  findRateLimitTimestamps,
  incrementOtpChallengeAttempt,
  insertOtpChallenge,
  listAdmissionQueries,
  releaseRateLimitSlot,
  updateAdmissionQueryWithAudit,
} from '@/modules/admission-queries/admission-queries.repository';
import {
  ENQUIRY_SUCCESS_PHONE_WINDOW_SECONDS,
  generateReferenceCode,
  OTP_EXPIRY_MINUTES,
  OTP_IP_HOURLY_MAX,
  OTP_IP_HOURLY_WINDOW_SECONDS,
  OTP_MAX_ATTEMPTS,
  OTP_PHONE_HOURLY_MAX,
  OTP_PHONE_HOURLY_WINDOW_SECONDS,
  OTP_RESEND_COOLDOWN_SECONDS,
} from '@/modules/admission-queries/admission-queries.schemas';
import { createAuditOutboxStatement } from '@/modules/audit/audit.service';

const textEncoder = new TextEncoder();
const OTP_IP_PREFIX = 'adm-otp-ip:';
const OTP_PHONE_PREFIX = 'adm-otp-phone:';
const ENQUIRY_PHONE_PREFIX = 'adm-enq-phone:';
const ENQUIRY_IP_PREFIX = 'adm-ip:';
const OTP_SENT_MESSAGE = 'Verification OTP sent to your WhatsApp.';
const DUMMY_OTP_HASH_HEX = '0'.repeat(64);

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

function logAdmissionWarn(event, details = {}) {
  console.warn(
    JSON.stringify({
      level: 'WARN',
      event,
      ...details,
    })
  );
}

function formatWaitDuration(seconds) {
  if (seconds <= 60) {
    return `${seconds} second${seconds === 1 ? '' : 's'}`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

function computeSingleWindowRetryAfterSeconds(timestampsDesc, windowSeconds, nowMs) {
  return computeRetryAfterSeconds(
    timestampsDesc,
    {
      shortMax: 1,
      shortWindowSeconds: windowSeconds,
      longMax: 1,
      longWindowSeconds: windowSeconds,
    },
    nowMs
  );
}

function buildEnquiryRateLimitMessage(retryAfterSeconds) {
  return `An enquiry was already submitted for this mobile number recently. Please wait ${formatWaitDuration(retryAfterSeconds)} before submitting another enquiry.`;
}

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
 * Request a 6-digit WhatsApp verification OTP for a public Admission Enquiry.
 * Enforces honeypot sink, 1/hour successful-enquiry pre-check, 5/hour IP cap,
 * and 1/60s + 3/hour mobile caps atomically in `DB_STUDENTS`.
 *
 * @param {{
 *   env: Record<string, unknown>,
 *   payload: { phone: string, website?: string },
 *   clientIp?: string | null,
 *   requestId?: string | null,
 *   nowDate?: Date,
 * }} params
 */
export async function requestAdmissionQueryOtpService({
  env,
  payload,
  clientIp = null,
  requestId = null,
  nowDate = new Date(),
}) {
  // 1. Silent honeypot sink (no D1 writes, no WhatsApp dispatch).
  if (typeof payload?.website === 'string' && payload.website.trim().length > 0) {
    return {
      challengeId: crypto.randomUUID(),
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
      maxAttempts: OTP_MAX_ATTEMPTS,
      message: OTP_SENT_MESSAGE,
    };
  }

  const db = getDomainDb(env, D1_BINDINGS.STUDENTS);

  let sessionSecret;
  try {
    sessionSecret = getSessionSecret(env);
  } catch {
    logAdmissionWarn('ADMISSION_QUERY_SECRET_UNAVAILABLE', { requestId: requestId ?? null });
    throw new AdmissionQueriesServiceError(
      'SERVICE_UNAVAILABLE',
      503,
      'Admission enquiry service is temporarily unavailable. Please try again later.'
    );
  }

  // 2. Domain-separated keyed HMAC-SHA-256 keys (never store plaintext phone/IP in OTP/rate-limit tables).
  const otpIpHash = clientIp ? await hashRateLimitKey(sessionSecret, OTP_IP_PREFIX, clientIp) : null;
  const otpPhoneHash = await hashRateLimitKey(sessionSecret, OTP_PHONE_PREFIX, payload.phone);
  const enquiryPhoneHash = await hashRateLimitKey(sessionSecret, ENQUIRY_PHONE_PREFIX, payload.phone);

  const currentIso = nowIso(nowDate);
  const nowMs = nowDate.getTime();
  const enquiryWindowStartIso = new Date(
    nowMs - ENQUIRY_SUCCESS_PHONE_WINDOW_SECONDS * 1000
  ).toISOString();
  const ipHourlySinceIso = new Date(nowMs - OTP_IP_HOURLY_WINDOW_SECONDS * 1000).toISOString();
  const phoneCooldownSinceIso = new Date(nowMs - OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString();
  const phoneHourlySinceIso = new Date(nowMs - OTP_PHONE_HOURLY_WINDOW_SECONDS * 1000).toISOString();

  // 3. Pre-check 1/hour successful enquiry limit BEFORE consuming OTP slots or calling WhatsApp.
  const recentEnquiryTimestamps = await findRateLimitTimestamps({
    db,
    bucketType: 'PHONE',
    keyHash: enquiryPhoneHash,
    sinceIso: enquiryWindowStartIso,
    limit: 1,
  });
  if (recentEnquiryTimestamps.length >= 1) {
    const retryAfterSeconds = computeSingleWindowRetryAfterSeconds(
      recentEnquiryTimestamps,
      ENQUIRY_SUCCESS_PHONE_WINDOW_SECONDS,
      nowMs
    );
    throw new AdmissionQueriesServiceError(
      'RATE_LIMITED',
      429,
      buildEnquiryRateLimitMessage(retryAfterSeconds),
      [],
      { retryAfterSeconds }
    );
  }

  // 4. Atomic IP hourly cap (5/hour).
  let ipRlId = null;
  if (otpIpHash) {
    ipRlId = crypto.randomUUID();
    const ipAllowed = await consumeRateLimitSlot({
      db,
      id: ipRlId,
      bucketType: 'IP',
      keyHash: otpIpHash,
      windowStartIso: ipHourlySinceIso,
      maxCount: OTP_IP_HOURLY_MAX,
      nowIso: currentIso,
    });
    if (!ipAllowed) {
      const recentIpTimestamps = await findRateLimitTimestamps({
        db,
        bucketType: 'IP',
        keyHash: otpIpHash,
        sinceIso: ipHourlySinceIso,
        limit: OTP_IP_HOURLY_MAX,
      });
      const retryAfterSeconds = computeRetryAfterSeconds(
        recentIpTimestamps,
        {
          shortMax: OTP_IP_HOURLY_MAX,
          shortWindowSeconds: OTP_IP_HOURLY_WINDOW_SECONDS,
          longMax: OTP_IP_HOURLY_MAX,
          longWindowSeconds: OTP_IP_HOURLY_WINDOW_SECONDS,
        },
        nowMs
      );
      throw new AdmissionQueriesServiceError(
        'RATE_LIMITED',
        429,
        `Too many OTP requests from this network. Please wait ${formatWaitDuration(retryAfterSeconds)} before trying again.`,
        [],
        { retryAfterSeconds }
      );
    }
  }

  // 5. Atomic phone dual-window cap (1/60s resend cooldown + 3/hour).
  const phoneRlId = crypto.randomUUID();
  const phoneAllowed = await consumeDualWindowRateLimitSlot({
    db,
    id: phoneRlId,
    bucketType: 'PHONE',
    keyHash: otpPhoneHash,
    shortWindowStartIso: phoneCooldownSinceIso,
    shortMaxCount: 1,
    longWindowStartIso: phoneHourlySinceIso,
    longMaxCount: OTP_PHONE_HOURLY_MAX,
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
      keyHash: otpPhoneHash,
      sinceIso: phoneHourlySinceIso,
      limit: OTP_PHONE_HOURLY_MAX,
    });
    const retryAfterSeconds = computeRetryAfterSeconds(
      recentPhoneTimestamps,
      {
        shortMax: 1,
        shortWindowSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        longMax: OTP_PHONE_HOURLY_MAX,
        longWindowSeconds: OTP_PHONE_HOURLY_WINDOW_SECONDS,
      },
      nowMs
    );
    const isCooldown =
      recentPhoneTimestamps.length < OTP_PHONE_HOURLY_MAX &&
      retryAfterSeconds <= OTP_RESEND_COOLDOWN_SECONDS;
    throw new AdmissionQueriesServiceError(
      'RATE_LIMITED',
      429,
      isCooldown
        ? `Please wait ${formatWaitDuration(retryAfterSeconds)} before requesting another OTP.`
        : `Hourly OTP limit reached for this mobile number. Please wait ${formatWaitDuration(retryAfterSeconds)} before trying again.`,
      [],
      { retryAfterSeconds }
    );
  }

  // 6. Initialize WhatsApp provider before writing challenge (keep IP slot consumed on outage).
  let whatsapp;
  try {
    whatsapp = createWhatsAppProvider(env);
  } catch (error) {
    logAdmissionWarn('ADMISSION_OTP_PROVIDER_UNAVAILABLE', {
      requestId: requestId ?? null,
      errorName: error?.name ?? 'Error',
      reason: 'PROVIDER_INIT_FAILED',
    });
    try {
      await releaseRateLimitSlot({ db, id: phoneRlId });
    } catch {
      // Best-effort refund.
    }
    throw new AdmissionQueriesServiceError(
      'WHATSAPP_PROVIDER_UNAVAILABLE',
      503,
      'WhatsApp OTP delivery is temporarily unavailable. Please try again in a few moments.'
    );
  }

  // 7. Persist PENDING challenge (hashes only, 5-minute expiry, 5 max attempts).
  const challengeId = crypto.randomUUID();
  const otpCode = generateOtpCode();
  const otpHash = await hashOtp(sessionSecret, challengeId, payload.phone, otpCode);
  const expiresAt = addMinutesIso(OTP_EXPIRY_MINUTES, nowDate);

  try {
    await insertOtpChallenge({
      db,
      record: {
        id: challengeId,
        phoneHash: otpPhoneHash,
        otpHash,
        expiresAt,
        maxAttempts: OTP_MAX_ATTEMPTS,
        requestIpHash: otpIpHash,
        createdAt: currentIso,
      },
    });
  } catch (error) {
    try {
      await releaseRateLimitSlot({ db, id: phoneRlId });
    } catch {
      // Best-effort refund.
    }
    throw error;
  }

  // 8. Dispatch WhatsApp OTP with admission-enquiry purpose and idempotency prefix.
  let delivery;
  try {
    delivery = await whatsapp.sendOtp({
      phoneNormalized: payload.phone,
      otpCode,
      challengeId,
      expiryMinutes: OTP_EXPIRY_MINUTES,
      purpose: 'admission_enquiry',
      keyPrefix: 'sms-enq-otp-',
    });
  } catch (error) {
    logAdmissionWarn('ADMISSION_OTP_DISPATCH_ERROR', {
      requestId: requestId ?? null,
      challengeId,
      errorName: error?.name ?? 'Error',
    });
    try {
      await completeOtpChallengeDelivery({
        db,
        challengeId,
        phoneHash: otpPhoneHash,
        deliveryStatus: 'FAILED',
        providerJobId: null,
        nowIso: currentIso,
        invalidateOlder: false,
      });
    } catch {
      // Best-effort status update.
    }
    try {
      await releaseRateLimitSlot({ db, id: phoneRlId });
    } catch {
      // Best-effort refund.
    }
    throw new AdmissionQueriesServiceError(
      'WHATSAPP_PROVIDER_UNAVAILABLE',
      503,
      'WhatsApp OTP delivery is temporarily unavailable. Please try again in a few moments.'
    );
  }

  if (delivery?.ok) {
    await completeOtpChallengeDelivery({
      db,
      challengeId,
      phoneHash: otpPhoneHash,
      deliveryStatus: 'DELIVERED',
      providerJobId: typeof delivery.providerJobId === 'string' ? delivery.providerJobId : null,
      nowIso: currentIso,
      invalidateOlder: true,
    });
    return {
      challengeId,
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
      maxAttempts: OTP_MAX_ATTEMPTS,
      message: OTP_SENT_MESSAGE,
    };
  }

  logAdmissionWarn('ADMISSION_OTP_DELIVERY_FAILED', {
    requestId: requestId ?? null,
    challengeId,
    errorCode: delivery?.errorCode ?? 'DELIVERY_FAILED',
    httpStatus: delivery?.httpStatus ?? null,
  });

  if (isRecipientRejectionFailure(delivery)) {
    await completeOtpChallengeDelivery({
      db,
      challengeId,
      phoneHash: otpPhoneHash,
      deliveryStatus: 'FAILED',
      providerJobId: null,
      nowIso: currentIso,
      invalidateOlder: false,
    });
    throw new AdmissionQueriesServiceError(
      'INVALID_WHATSAPP_NUMBER',
      400,
      'We could not deliver an OTP to this WhatsApp number. Please check the number and try again.'
    );
  }

  const nextDeliveryStatus = delivery?.status === 'unknown' ? 'UNKNOWN' : 'FAILED';
  await completeOtpChallengeDelivery({
    db,
    challengeId,
    phoneHash: otpPhoneHash,
    deliveryStatus: nextDeliveryStatus,
    providerJobId: null,
    nowIso: currentIso,
    invalidateOlder: false,
  });
  try {
    await releaseRateLimitSlot({ db, id: phoneRlId });
  } catch {
    // Best-effort refund of phone slot only; keep IP slot consumed.
  }

  throw new AdmissionQueriesServiceError(
    'WHATSAPP_PROVIDER_UNAVAILABLE',
    503,
    delivery?.status === 'unknown'
      ? 'WhatsApp OTP delivery timed out. Please wait a moment and try again.'
      : 'WhatsApp OTP delivery is temporarily unavailable. Please try again in a few moments.'
  );
}

/**
 * Process a public Admission Enquiry submission after verifying its WhatsApp OTP challenge,
 * enforcing 1/hour successful enquiry per mobile atomically, and writing zero `audit_outbox`.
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
 *     challengeId: string,
 *     otp: string,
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
    logAdmissionWarn('ADMISSION_QUERY_SECRET_UNAVAILABLE', { requestId: requestId ?? null });
    throw new AdmissionQueriesServiceError(
      'SERVICE_UNAVAILABLE',
      503,
      'Admission enquiry service is temporarily unavailable. Please try again later.'
    );
  }

  // 2. Domain-separated keyed HMAC-SHA-256 digests.
  const otpPhoneHash = await hashRateLimitKey(sessionSecret, OTP_PHONE_PREFIX, payload.phone);
  const enquiryPhoneHash = await hashRateLimitKey(sessionSecret, ENQUIRY_PHONE_PREFIX, payload.phone);
  const ipHash = clientIp ? await hashRateLimitKey(sessionSecret, ENQUIRY_IP_PREFIX, clientIp) : null;

  // 3. Load and validate OTP challenge state before hash verification.
  const challenge = await findOtpChallengeByIdAndPhone({
    db,
    id: payload.challengeId,
    phoneHash: otpPhoneHash,
  });
  if (!challenge) {
    const dummyHash = await hashOtp(sessionSecret, 'dummy-adm-verify', payload.phone, payload.otp);
    timingSafeEqualHex(dummyHash, DUMMY_OTP_HASH_HEX);
    throw new AdmissionQueriesServiceError(
      'INVALID_OTP',
      400,
      'Invalid verification code. Please check the OTP or request a new one.'
    );
  }
  if (challenge.consumed_at) {
    throw new AdmissionQueriesServiceError(
      'CONFLICT',
      409,
      'This OTP has already been used. Please request a new OTP.'
    );
  }
  if (challenge.delivery_status !== 'DELIVERED') {
    throw new AdmissionQueriesServiceError(
      'INVALID_OTP',
      400,
      'Invalid verification code. Please check the OTP or request a new one.'
    );
  }
  if (challenge.invalidated_at) {
    if (Number(challenge.attempts) >= Number(challenge.max_attempts)) {
      throw new AdmissionQueriesServiceError(
        'OTP_MAX_ATTEMPTS',
        429,
        'Too many incorrect attempts. Please request a new OTP.'
      );
    }
    throw new AdmissionQueriesServiceError(
      'INVALID_OTP',
      400,
      'This OTP is no longer valid. Please use the latest OTP or request a new one.'
    );
  }
  if (isExpiredIso(challenge.expires_at, nowDate)) {
    throw new AdmissionQueriesServiceError(
      'OTP_EXPIRED',
      400,
      'This OTP has expired. Please request a new OTP.'
    );
  }
  if (Number(challenge.attempts) >= Number(challenge.max_attempts)) {
    throw new AdmissionQueriesServiceError(
      'OTP_MAX_ATTEMPTS',
      429,
      'Too many incorrect attempts. Please request a new OTP.'
    );
  }

  // 4. Pre-check 1/hour successful enquiry limit for this mobile number.
  const nowMs = nowDate.getTime();
  const enquiryWindowStartIso = new Date(
    nowMs - ENQUIRY_SUCCESS_PHONE_WINDOW_SECONDS * 1000
  ).toISOString();
  const recentEnquiryTimestamps = await findRateLimitTimestamps({
    db,
    bucketType: 'PHONE',
    keyHash: enquiryPhoneHash,
    sinceIso: enquiryWindowStartIso,
    limit: 1,
  });
  if (recentEnquiryTimestamps.length >= 1) {
    const retryAfterSeconds = computeSingleWindowRetryAfterSeconds(
      recentEnquiryTimestamps,
      ENQUIRY_SUCCESS_PHONE_WINDOW_SECONDS,
      nowMs
    );
    throw new AdmissionQueriesServiceError(
      'RATE_LIMITED',
      429,
      buildEnquiryRateLimitMessage(retryAfterSeconds),
      [],
      { retryAfterSeconds }
    );
  }

  // 5. Constant-time OTP verification with atomic attempt accounting.
  const candidateHash = await hashOtp(sessionSecret, challenge.id, payload.phone, payload.otp);
  if (!timingSafeEqualHex(candidateHash, challenge.otp_hash)) {
    const { updated, row } = await incrementOtpChallengeAttempt({
      db,
      challengeId: challenge.id,
      phoneHash: otpPhoneHash,
      nowIso: currentIso,
    });
    const updatedAttempts = Number(row?.attempts ?? Number(challenge.attempts) + 1);
    const maxAttempts = Number(row?.max_attempts ?? challenge.max_attempts ?? OTP_MAX_ATTEMPTS);
    if (updatedAttempts >= maxAttempts) {
      throw new AdmissionQueriesServiceError(
        'OTP_MAX_ATTEMPTS',
        429,
        'Too many incorrect attempts. Please request a new OTP.'
      );
    }
    if (!updated) {
      throw new AdmissionQueriesServiceError(
        'INVALID_OTP',
        400,
        'This OTP is no longer valid. Please use the latest OTP or request a new one.'
      );
    }
    const remaining = Math.max(0, maxAttempts - updatedAttempts);
    const message = `Incorrect OTP. ${remaining} attempt(s) remaining.`;
    throw new AdmissionQueriesServiceError('INVALID_OTP', 400, message, [
      { field: 'otp', message, attemptsRemaining: remaining },
    ]);
  }

  // 6. Atomically consume OTP + claim 1/hour enquiry slot + insert enquiry (zero audit_outbox).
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
  const enquiryRateLimitId = crypto.randomUUID();

  let batchOutcome;
  try {
    batchOutcome = await consumeOtpAndInsertEnquiryBatch({
      db,
      challengeId: challenge.id,
      otpPhoneHash,
      enquiryPhoneKeyHash: enquiryPhoneHash,
      enquiryRateLimitId,
      record,
      nowIso: currentIso,
      enquiryWindowStartIso,
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      record.referenceCode = generateReferenceCode(nowDate);
      batchOutcome = await consumeOtpAndInsertEnquiryBatch({
        db,
        challengeId: challenge.id,
        otpPhoneHash,
        enquiryPhoneKeyHash: enquiryPhoneHash,
        enquiryRateLimitId,
        record,
        nowIso: currentIso,
        enquiryWindowStartIso,
      });
    } else {
      throw error;
    }
  }

  if (!batchOutcome.consumed) {
    const latest = await findOtpChallengeByIdAndPhone({
      db,
      id: challenge.id,
      phoneHash: otpPhoneHash,
    });
    if (latest?.consumed_at) {
      throw new AdmissionQueriesServiceError(
        'CONFLICT',
        409,
        'This OTP has already been used. Please request a new OTP.'
      );
    }
    if (latest && isExpiredIso(latest.expires_at, nowDate)) {
      throw new AdmissionQueriesServiceError(
        'OTP_EXPIRED',
        400,
        'This OTP has expired. Please request a new OTP.'
      );
    }
    if (latest && Number(latest.attempts) >= Number(latest.max_attempts)) {
      throw new AdmissionQueriesServiceError(
        'OTP_MAX_ATTEMPTS',
        429,
        'Too many incorrect attempts. Please request a new OTP.'
      );
    }
    throw new AdmissionQueriesServiceError(
      'CONFLICT',
      409,
      'This OTP is no longer valid. Please request a new OTP.'
    );
  }

  if (!batchOutcome.rateLimitAllowed) {
    const postRaceTimestamps = await findRateLimitTimestamps({
      db,
      bucketType: 'PHONE',
      keyHash: enquiryPhoneHash,
      sinceIso: enquiryWindowStartIso,
      limit: 1,
    });
    const retryAfterSeconds = computeSingleWindowRetryAfterSeconds(
      postRaceTimestamps,
      ENQUIRY_SUCCESS_PHONE_WINDOW_SECONDS,
      nowMs
    );
    throw new AdmissionQueriesServiceError(
      'RATE_LIMITED',
      429,
      buildEnquiryRateLimitMessage(retryAfterSeconds),
      [],
      { retryAfterSeconds }
    );
  }

  if (!batchOutcome.inserted) {
    throw new AdmissionQueriesServiceError(
      'SERVICE_UNAVAILABLE',
      503,
      'Unable to save your enquiry right now. Please try again.'
    );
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
