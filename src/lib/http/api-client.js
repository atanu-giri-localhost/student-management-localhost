/**
 * Shared browser-side JSON fetch helper for `/api/v1/*` endpoints.
 *
 * Always sends credentials (`HttpOnly` session cookie) and normalizes
 * standard `{ data, pagination, error, meta }` envelopes.
 */

export class ApiClientError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, code?: string, details?: unknown[] }} [options]
   */
  constructor(message, options = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.status = options.status ?? 500;
    this.code = options.code ?? 'API_ERROR';
    this.details = Array.isArray(options.details) ? options.details : [];
  }
}

/**
 * Determine whether a request body is a plain object that must be JSON-encoded.
 * Strings, FormData, Blob, URLSearchParams, ArrayBuffer, and typed arrays are
 * passed through untouched.
 *
 * @param {unknown} body
 * @returns {boolean}
 */
function isJsonSerializableBody(body) {
  if (body === undefined || body === null || typeof body !== 'object') return false;
  if (typeof FormData !== 'undefined' && body instanceof FormData) return false;
  if (typeof Blob !== 'undefined' && body instanceof Blob) return false;
  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return false;
  if (typeof ArrayBuffer !== 'undefined') {
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return false;
  }
  return true;
}

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const RETRYABLE_GET_STATUSES = new Set([502, 503, 504]);

/**
 * Determine whether a failed request should be retried once.
 * Only idempotent `GET` requests on attempt `0` with a retryable gateway status qualify.
 *
 * @param {string | undefined} method
 * @param {number} status
 * @param {number} attempt
 * @returns {boolean}
 */
export function shouldRetryGetRequest(method, status, attempt) {
  return (
    String(method || 'GET').toUpperCase() === 'GET' &&
    attempt === 0 &&
    RETRYABLE_GET_STATUSES.has(status)
  );
}

function createAbortError(name, message) {
  if (typeof DOMException === 'function') {
    return new DOMException(message, name);
  }
  const err = new Error(message);
  err.name = name;
  return err;
}

/**
 * Compose a per-attempt timeout signal with an optional caller `AbortSignal`.
 * Falls back safely to `AbortController` + `setTimeout` when `AbortSignal.any` or
 * `AbortSignal.timeout` is unavailable.
 *
 * @param {AbortSignal | null | undefined} callerSignal
 * @param {number} timeoutMs
 * @returns {{ signal: AbortSignal | undefined, cleanup: () => void }}
 */
function createAttemptSignal(callerSignal, timeoutMs) {
  const hasTimeout =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function';
  const hasAny =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function';

  if (hasTimeout && hasAny) {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeoutSignal]) : timeoutSignal;
    return { signal, cleanup: () => {} };
  }

  if (hasTimeout && !callerSignal) {
    return { signal: AbortSignal.timeout(timeoutMs), cleanup: () => {} };
  }

  if (typeof AbortController === 'undefined') {
    return { signal: callerSignal ?? undefined, cleanup: () => {} };
  }

  const controller = new AbortController();
  let timerId = null;

  const onCallerAbort = () => {
    controller.abort(
      callerSignal?.reason ?? createAbortError('AbortError', 'The operation was aborted.')
    );
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      onCallerAbort();
      return { signal: controller.signal, cleanup: () => {} };
    }
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  if (timeoutMs > 0) {
    timerId = setTimeout(() => {
      controller.abort(createAbortError('TimeoutError', 'The operation timed out.'));
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (callerSignal) {
        callerSignal.removeEventListener('abort', onCallerAbort);
      }
    },
  };
}

/**
 * Wait briefly before retrying a GET request, aborting immediately if the caller cancels.
 *
 * @param {number} delayMs
 * @param {AbortSignal | null | undefined} callerSignal
 * @returns {Promise<void>}
 */
function waitForRetry(delayMs, callerSignal) {
  if (callerSignal?.aborted) {
    return Promise.reject(
      callerSignal.reason ?? createAbortError('AbortError', 'The operation was aborted.')
    );
  }

  return new Promise((resolve, reject) => {
    let timerId = null;
    const onAbort = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      reject(
        callerSignal?.reason ?? createAbortError('AbortError', 'The operation was aborted.')
      );
    };

    if (callerSignal) {
      callerSignal.addEventListener('abort', onAbort, { once: true });
    }

    timerId = setTimeout(() => {
      timerId = null;
      if (callerSignal) {
        callerSignal.removeEventListener('abort', onAbort);
      }
      resolve();
    }, delayMs);
  });
}

let unauthorizedHandler = null;

/**
 * Register a global callback invoked when a non-auth API request responds with 401.
 * Passing `null` or a non-function clears the handler.
 *
 * @param {((info: { url: string, status: number }) => void) | null} fn
 */
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = typeof fn === 'function' ? fn : null;
}

/**
 * Fetch JSON from an internal `/api/v1/*` route.
 *
 * @template T
 * @param {string} url
 * @param {RequestInit} [options]
 * @returns {Promise<{ data: T, pagination?: { page: number, pageSize: number, total: number, totalPages: number }, meta?: { requestId?: string } }>}
 */
export async function apiFetch(url, options = {}) {
  const { signal, ...restOptions } = options;
  const hasBody = restOptions.body !== undefined;
  const body = isJsonSerializableBody(restOptions.body)
    ? JSON.stringify(restOptions.body)
    : restOptions.body;

  const headers = new Headers(restOptions.headers);
  if (hasBody && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const method = String(restOptions.method || 'GET').toUpperCase();
  let response;
  let payload = null;
  let attemptCleanup = () => {};

  try {
    for (let attempt = 0; attempt <= 1; attempt += 1) {
      const attemptAbort = createAttemptSignal(signal, DEFAULT_REQUEST_TIMEOUT_MS);
      attemptCleanup = attemptAbort.cleanup;

      try {
        response = await fetch(url, {
          credentials: 'include',
          ...restOptions,
          body,
          headers,
          ...(attemptAbort.signal !== undefined ? { signal: attemptAbort.signal } : {}),
        });
      } catch (err) {
        attemptCleanup();
        attemptCleanup = () => {};
        throw err;
      }

      if (shouldRetryGetRequest(method, response.status, attempt) && !signal?.aborted) {
        attemptCleanup();
        attemptCleanup = () => {};
        try {
          response.body?.cancel?.()?.catch?.(() => {});
        } catch {
          // Ignore stream cancel errors before retrying.
        }
        const retryDelayMs = 150 + Math.floor(Math.random() * 200);
        await waitForRetry(retryDelayMs, signal);
        continue;
      }

      break;
    }

    payload = await response.json().catch(() => null);
  } finally {
    attemptCleanup();
  }

  if (!response.ok) {
    if (
      response.status === 401 &&
      unauthorizedHandler &&
      typeof url === 'string' &&
      !url.startsWith('/api/v1/auth/')
    ) {
      try {
        unauthorizedHandler({ url, status: response.status });
      } catch {
        // Never allow handler errors to mask the 401 ApiClientError.
      }
    }

    const message =
      payload?.error?.message ||
      (response.status === 401
        ? 'Your session has expired. Please sign in again.'
        : response.status === 403
          ? 'You do not have permission to access this resource.'
          : `Request failed (${response.status}).`);
    throw new ApiClientError(message, {
      status: response.status,
      code: payload?.error?.code || (response.status === 401 ? 'UNAUTHORIZED' : 'API_ERROR'),
      details: payload?.error?.details,
    });
  }

  return payload ?? { data: null };
}
