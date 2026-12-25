/**
 * Transport by Ogensync (RelayWA API v1.2.0) WhatsApp OTP delivery adapter.
 * Docs / OpenAPI verified against https://transport.ogensync.com/downloads/openapi.json.
 *
 * Security & Billing Invariants:
 * - Always sends Idempotency-Key: sms-otp-<challengeId> (8-128 chars, ^[A-Za-z0-9._:-]+$).
 * - Never creates a new Idempotency-Key when retrying deterministic 429/503 failures.
 * - Never retries unknown outcomes (timeouts or network errors) per RelayWA OpenAPI v1.2.0.
 * - Enforces HTTPS (localhost HTTP allowed outside production), rejects baseUrl credentials/paths,
 *   and disables HTTP redirects (`redirect: 'manual'`; 3xx treated as failure) so Bearer keys cannot leak.
 * - Never logs bearer API keys or plaintext OTP codes.
 */

const DEFAULT_OGENSYNC_BASE_URL = 'https://transport.ogensync.com';
const SAFE_IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const REQUEST_TIMEOUT_MS = 12_000;
const DEFAULT_RETRY_DELAY_MS = 150;
const MAX_RETRY_DELAY_MS = 2_000;
const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function validateOgensyncBaseUrl(rawBaseUrl, environment = 'production') {
  const candidate = (
    typeof rawBaseUrl === 'string' && rawBaseUrl.trim().length > 0
      ? rawBaseUrl.trim()
      : DEFAULT_OGENSYNC_BASE_URL
  ).replace(/\/+$/, '');

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('OGENSYNC_BASE_URL must be a valid URL.');
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('OGENSYNC_BASE_URL must not contain credentials, query parameters, or fragments.');
  }
  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    throw new Error('OGENSYNC_BASE_URL must not contain a base path.');
  }

  const normalizedEnv = String(environment || 'production').trim().toLowerCase();
  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    normalizedEnv !== 'production' &&
    LOCALHOST_HOSTNAMES.has(parsed.hostname.toLowerCase());

  if (!isHttps && !isLocalHttp) {
    throw new Error('OGENSYNC_BASE_URL must use https://.');
  }

  return parsed.origin;
}

function computeRetryDelayMs(retryAfterHeader, configuredDelayMs) {
  if (typeof configuredDelayMs === 'number' && Number.isFinite(configuredDelayMs) && configuredDelayMs >= 0) {
    return Math.min(MAX_RETRY_DELAY_MS, configuredDelayMs);
  }
  if (typeof retryAfterHeader === 'string' && /^\d+$/.test(retryAfterHeader.trim())) {
    const seconds = Number.parseInt(retryAfterHeader.trim(), 10);
    if (seconds > 0) {
      return Math.min(MAX_RETRY_DELAY_MS, seconds * 1000);
    }
  }
  return DEFAULT_RETRY_DELAY_MS;
}

/**
 * Format the plain-text WhatsApp OTP message body.
 *
 * @param {{ otpCode: string, expiryMinutes: number, instituteName?: string, purpose?: string }} params
 * @returns {string}
 */
export function buildOtpMessageText({
  otpCode,
  expiryMinutes,
  instituteName = 'Shri Ramkrishna Bhaban',
  purpose,
}) {
  if (purpose === 'admission_enquiry') {
    return `Your ${instituteName} admission enquiry OTP is ${otpCode}. Valid for ${expiryMinutes} minutes. Do not share this code with anyone.`;
  }
  return `Your ${instituteName} login OTP is ${otpCode}. Valid for ${expiryMinutes} minutes. Do not share this code with anyone.`;
}

/**
 * Format the plain-text WhatsApp student login recovery code message body.
 * Never log the returned text because it contains the one-time setupCode.
 *
 * @param {{
 *   studentName: string,
 *   classLabel?: string | null,
 *   rollNumber?: string | null,
 *   setupCode: string,
 *   expiryHours?: number,
 *   appUrl?: string | null,
 *   instituteName?: string,
 * }} params
 * @returns {string}
 */
export function buildStudentRecoveryMessageText({
  studentName,
  classLabel,
  rollNumber,
  setupCode,
  expiryHours = 24,
  appUrl,
  instituteName = 'Shri Ramkrishna Bhaban',
}) {
  const safeName = typeof studentName === 'string' && studentName.trim() ? studentName.trim() : 'your child';
  const detailParts = [];
  if (typeof classLabel === 'string' && classLabel.trim()) {
    detailParts.push(classLabel.trim());
  }
  if (typeof rollNumber === 'string' && rollNumber.trim()) {
    detailParts.push(`Roll ${rollNumber.trim()}`);
  }
  const studentDescriptor = detailParts.length > 0 ? `${safeName} (${detailParts.join(', ')})` : safeName;
  const normalizedUrl = typeof appUrl === 'string' && appUrl.trim() ? appUrl.trim().replace(/\/+$/, '') : '';
  const portalSuffix = normalizedUrl ? ` Student portal: ${normalizedUrl}` : '';
  return `${instituteName}: One-time student login recovery code for ${studentDescriptor} is ${setupCode}. Valid for ${expiryHours} hours. Use it to set a new password (8 to 15 characters). Do not share this code outside your family.${portalSuffix}`;
}

/**
 * Derive an Ogensync-compliant Idempotency-Key (`8..128` chars matching `^[A-Za-z0-9._:-]+$`).
 *
 * @param {string} challengeId
 * @param {string} [keyPrefix='sms-otp-']
 * @returns {string}
 */
export function buildIdempotencyKey(challengeId, keyPrefix = 'sms-otp-') {
  const sanitized = String(challengeId).replace(/[^A-Za-z0-9._:-]/g, '');
  const key = `${keyPrefix}${sanitized}`.slice(0, 128);
  if (!SAFE_IDEMPOTENCY_PATTERN.test(key)) {
    throw new RangeError('Unable to derive valid Idempotency-Key from challengeId.');
  }
  return key;
}

/**
 * Create a Transport by Ogensync WhatsApp provider instance.
 *
 * @param {{
 *   apiKey: string,
 *   baseUrl?: string,
 *   instituteName?: string,
 *   environment?: string,
 *   retryDelayMs?: number,
 *   fetchFn?: typeof fetch,
 * }} config
 */
export function createOgensyncWhatsAppProvider(config) {
  const normalizedApiKey =
    typeof config?.apiKey === 'string'
      ? config.apiKey.trim().replace(/^Bearer\s+/i, '').trim()
      : '';
  if (!normalizedApiKey) {
    throw new Error('Ogensync WhatsApp provider requires WHATSAPP_API_KEY.');
  }

  const baseUrl = validateOgensyncBaseUrl(config.baseUrl, config.environment);
  const apiKey = normalizedApiKey;
  const instituteName = config.instituteName || 'Shri Ramkrishna Bhaban';
  const fetchFn = config.fetchFn || fetch;

  /**
   * Execute a single POST /v1/messages call with fixed Idempotency-Key.
   * Retries at most once on deterministic HTTP 429/503 using the exact same key;
   * never automatically retries unknown outcomes (timeouts / transport failures).
   *
   * @param {{ phoneNormalized: string, message: string, challengeId: string, keyPrefix?: string }} params
   * @returns {Promise<{ ok: boolean, providerJobId: string | null, status: string, chargePaise?: number, replayed?: boolean, errorCode?: string, httpStatus?: number }>}
   */
  async function dispatchTextMessage({ phoneNormalized, message, challengeId, keyPrefix }) {
    const idempotencyKey = buildIdempotencyKey(challengeId, keyPrefix);
    const payload = JSON.stringify({
      phone: phoneNormalized,
      type: 'text',
      message,
    });

    const maxAttempts = 2;
    let lastResult = {
      ok: false,
      providerJobId: null,
      status: 'failed',
      errorCode: 'PROVIDER_REQUEST_FAILED',
    };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let retryAfterHeader = null;
      try {
        const response = await fetchFn(`${baseUrl}/v1/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: payload,
          redirect: 'manual',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        retryAfterHeader = response?.headers?.get?.('retry-after') ?? null;

        if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
          return {
            ok: false,
            providerJobId: null,
            status: 'failed',
            errorCode: 'HTTP_REDIRECT',
            httpStatus: response.status || 302,
          };
        }

        let parsedBody = null;
        try {
          parsedBody = await response.json();
        } catch {
          parsedBody = null;
        }

        if (response.status === 202 || response.ok) {
          if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
            return {
              ok: false,
              providerJobId: null,
              status: 'failed',
              errorCode: 'INVALID_PROVIDER_RESPONSE',
              httpStatus: response.status,
            };
          }
          return {
            ok: true,
            providerJobId: parsedBody.jobId ?? null,
            status: parsedBody.status ?? 'queued',
            chargePaise: typeof parsedBody.chargePaise === 'number' ? parsedBody.chargePaise : undefined,
            replayed: Boolean(parsedBody.replayed),
          };
        }

        const errorCode = parsedBody?.error?.code || `HTTP_${response.status}`;
        lastResult = {
          ok: false,
          providerJobId: null,
          status: 'failed',
          errorCode,
          httpStatus: response.status,
        };

        // Retry once ONLY on deterministic 429 or 503 with the exact same Idempotency-Key.
        const isTransient = response.status === 429 || response.status === 503;
        if (!isTransient || attempt === maxAttempts) {
          return lastResult;
        }
      } catch (error) {
        const isTimeout =
          error?.name === 'TimeoutError' ||
          (error?.cause?.name === 'TimeoutError' && /timeout|timed out/i.test(String(error?.cause?.message ?? '')));
        // Per RelayWA OpenAPI v1.2.0: never automatically resend unknown outcomes.
        return {
          ok: false,
          providerJobId: null,
          status: 'unknown',
          errorCode: isTimeout ? 'PROVIDER_TIMEOUT' : 'NETWORK_OR_TIMEOUT_ERROR',
        };
      }

      const delayMs = computeRetryDelayMs(retryAfterHeader, config.retryDelayMs);
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    return lastResult;
  }

  /**
   * Dispatch a pre-formatted plain-text WhatsApp message (e.g., student recovery code)
   * using the same HTTPS-only, `redirect: 'manual'`, Idempotency-Key transport.
   *
   * @param {{ phoneNormalized: string, messageText: string, challengeId: string, keyPrefix?: string }} params
   */
  async function sendMessageText({ phoneNormalized, messageText, challengeId, keyPrefix = 'sms-rec-' }) {
    return await dispatchTextMessage({
      phoneNormalized,
      message: messageText,
      challengeId,
      keyPrefix,
    });
  }

  /**
   * Dispatch a WhatsApp OTP message or custom recovery message when `messageText` is provided.
   *
   * @param {{ phoneNormalized: string, otpCode?: string, challengeId: string, expiryMinutes?: number, purpose?: string, keyPrefix?: string, messageText?: string }} params
   */
  async function sendOtp({
    phoneNormalized,
    otpCode,
    challengeId,
    expiryMinutes,
    purpose,
    keyPrefix,
    messageText,
  }) {
    const resolvedKeyPrefix = keyPrefix ?? (purpose === 'student_recovery' ? 'sms-rec-' : 'sms-otp-');
    const message =
      typeof messageText === 'string' && messageText.trim().length > 0
        ? messageText
        : buildOtpMessageText({ otpCode, expiryMinutes, instituteName, purpose });

    return await dispatchTextMessage({
      phoneNormalized,
      message,
      challengeId,
      keyPrefix: resolvedKeyPrefix,
    });
  }

  /**
   * Query Ogensync WhatsApp connection state (`GET /v1/session`, requires `session:read` scope).
   */
  async function checkSessionStatus() {
    try {
      const response = await fetchFn(`${baseUrl}/v1/session`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const parsedBody = await response.json().catch(() => null);
      if (!response.ok || !parsedBody || typeof parsedBody !== 'object') {
        return {
          ok: false,
          connected: false,
          state: parsedBody?.error?.code || `HTTP_${response.status}`,
        };
      }
      return {
        ok: true,
        connected: Boolean(parsedBody?.connection?.connected),
        state: parsedBody?.connection?.state || 'unknown',
      };
    } catch {
      return {
        ok: false,
        connected: false,
        state: 'UNREACHABLE',
      };
    }
  }

  /**
   * Look up message job status (`GET /v1/messages/{id}`) without triggering retries or charges.
   *
   * @param {string} jobId
   */
  async function getMessageStatus(jobId) {
    if (!jobId || typeof jobId !== 'string' || !jobId.trim()) {
      throw new RangeError('jobId is required to query Ogensync message status.');
    }
    try {
      const response = await fetchFn(`${baseUrl}/v1/messages/${encodeURIComponent(jobId.trim())}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
        return {
          ok: false,
          jobId: jobId.trim(),
          status: 'unknown',
          errorCode: 'HTTP_REDIRECT',
          httpStatus: response.status || 302,
        };
      }
      const parsedBody = await response.json().catch(() => null);
      if (!response.ok || !parsedBody || typeof parsedBody !== 'object') {
        return {
          ok: false,
          jobId: jobId.trim(),
          status: 'failed',
          errorCode: parsedBody?.error?.code || `HTTP_${response.status}`,
          httpStatus: response.status,
        };
      }
      return {
        ok: true,
        jobId: parsedBody.jobId ?? jobId.trim(),
        status: parsedBody.status ?? 'unknown',
        chargePaise: typeof parsedBody.chargePaise === 'number' ? parsedBody.chargePaise : undefined,
        refundedPaise: typeof parsedBody.refundedPaise === 'number' ? parsedBody.refundedPaise : undefined,
        httpStatus: response.status,
      };
    } catch (error) {
      const isTimeout =
        error?.name === 'TimeoutError' ||
        (error?.cause?.name === 'TimeoutError' && /timeout|timed out/i.test(String(error?.cause?.message ?? '')));
      return {
        ok: false,
        jobId: jobId.trim(),
        status: 'unknown',
        errorCode: isTimeout ? 'PROVIDER_TIMEOUT' : 'NETWORK_OR_TIMEOUT_ERROR',
      };
    }
  }

  return {
    name: 'OGENSYNC',
    sendOtp,
    sendMessageText,
    checkSessionStatus,
    getMessageStatus,
  };
}
