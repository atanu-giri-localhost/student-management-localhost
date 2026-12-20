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

  const response = await fetch(url, {
    credentials: 'include',
    ...restOptions,
    body,
    headers,
    ...(signal !== undefined ? { signal } : {}),
  });

  const payload = await response.json().catch(() => null);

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
