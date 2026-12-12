/**
 * Standard JSON response envelope builders for `/api/v1/*` Route Handlers.
 */

const SAFE_REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Validate or sanitize a correlation ID into a header-safe string.
 *
 * @param {string | null | undefined} requestId
 * @returns {string}
 */
export function resolveSafeRequestId(requestId) {
  if (typeof requestId === 'string') {
    const trimmed = requestId.trim();
    if (SAFE_REQUEST_ID_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }
  return `req_${crypto.randomUUID()}`;
}

/**
 * Extract an incoming correlation ID or generate a fresh request ID.
 *
 * @param {Request} [request]
 * @returns {string}
 */
export function createRequestId(request) {
  const incoming = request?.headers?.get('x-request-id')?.trim();
  if (incoming && SAFE_REQUEST_ID_PATTERN.test(incoming)) {
    return incoming;
  }
  return `req_${crypto.randomUUID()}`;
}

/**
 * Build headers including `X-Request-Id` and safe no-store defaults without mutating caller-provided headers.
 *
 * @param {string} requestId
 * @param {HeadersInit} [extraHeaders]
 * @returns {Headers}
 */
function buildHeaders(requestId, extraHeaders) {
  const headers = new Headers(extraHeaders);
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'private, no-store');
  }
  if (!headers.has('X-Content-Type-Options')) {
    headers.set('X-Content-Type-Options', 'nosniff');
  }
  headers.set('X-Request-Id', resolveSafeRequestId(requestId));
  return headers;
}

/**
 * Return a standard success JSON envelope: `{ data, meta: { ...meta, requestId } }`.
 *
 * @template T
 * @param {T} data
 * @param {{ status?: number, requestId?: string, headers?: HeadersInit, meta?: Record<string, unknown> }} [options]
 * @returns {Response}
 */
export function jsonOk(data, options = {}) {
  const status = options.status ?? 200;
  const requestId = resolveSafeRequestId(options.requestId);
  const extraMeta =
    options?.meta && typeof options.meta === 'object' && !Array.isArray(options.meta)
      ? options.meta
      : {};

  return Response.json(
    {
      data,
      meta: { ...extraMeta, requestId },
    },
    {
      status,
      headers: buildHeaders(requestId, options.headers),
    }
  );
}

/**
 * Return a standard paginated collection envelope:
 * `{ data, pagination: { page, pageSize, total, totalPages }, meta: { ...meta, requestId } }`.
 *
 * @template T
 * @param {T[]} data
 * @param {{ page: number, pageSize: number, total: number, totalPages?: number }} pagination
 * @param {{ status?: number, requestId?: string, headers?: HeadersInit, meta?: Record<string, unknown> }} [options]
 * @returns {Response}
 */
export function jsonPaginated(data, pagination, options = {}) {
  const status = options.status ?? 200;
  const requestId = resolveSafeRequestId(options.requestId);
  const page = Number.isInteger(pagination?.page) && pagination.page > 0 ? pagination.page : 1;
  const pageSize =
    Number.isInteger(pagination?.pageSize) && pagination.pageSize > 0 ? pagination.pageSize : 25;
  const total = Number.isInteger(pagination?.total) && pagination.total >= 0 ? pagination.total : 0;
  const computedTotalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const totalPages =
    typeof pagination?.totalPages === 'number' &&
    Number.isFinite(pagination.totalPages) &&
    pagination.totalPages >= 0
      ? Math.floor(pagination.totalPages)
      : computedTotalPages;

  const extraMeta =
    options?.meta && typeof options.meta === 'object' && !Array.isArray(options.meta)
      ? options.meta
      : {};

  return Response.json(
    {
      data,
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
      },
      meta: { ...extraMeta, requestId },
    },
    {
      status,
      headers: buildHeaders(requestId, options.headers),
    }
  );
}

/**
 * Return a standard error envelope:
 * `{ error: { code, message, details }, meta: { requestId } }`.
 *
 * @param {string | { code: string, message: string, details?: unknown[], status?: number, requestId?: string, headers?: HeadersInit }} codeOrConfig
 * @param {string} [message]
 * @param {{ status?: number, details?: unknown[], requestId?: string, headers?: HeadersInit }} [options]
 * @returns {Response}
 */
export function jsonError(codeOrConfig, message, options = {}) {
  const config =
    typeof codeOrConfig === 'object' && codeOrConfig !== null
      ? codeOrConfig
      : { code: codeOrConfig, message, ...options };

  const status = config.status ?? 500;
  const requestId = resolveSafeRequestId(config.requestId);
  const details = Array.isArray(config.details) ? config.details : [];

  return Response.json(
    {
      error: {
        code: config.code || 'INTERNAL_ERROR',
        message: config.message || 'An unexpected error occurred.',
        details,
      },
      meta: { requestId },
    },
    {
      status,
      headers: buildHeaders(requestId, config.headers),
    }
  );
}
