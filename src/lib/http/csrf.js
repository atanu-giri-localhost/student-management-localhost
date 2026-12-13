import { jsonError } from '@/lib/http/response';
import { readConfigString } from '@/lib/whatsapp/provider';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Extract the normalized origin (`scheme://host[:port]`) from a URL or header value.
 *
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function parseOrigin(value) {
  if (!value || typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'null') {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function extractHostnameFromHostHeader(hostHeaderValue) {
  if (!hostHeaderValue || typeof hostHeaderValue !== 'string') {
    return null;
  }
  const trimmed = hostHeaderValue.trim();
  if (!trimmed) {
    return null;
  }
  try {
    return new URL(`http://${trimmed}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Build the set of trusted same-origin origins for the current request and Worker env.
 * In production, when `NEXT_PUBLIC_APP_URL` is configured, strictly pin to its origin.
 * Untrusted `X-Forwarded-Host` / `X-Forwarded-Proto` headers are ignored unless `TRUST_PROXY_HEADERS === 'true'`.
 *
 * @param {Request} request
 * @param {Record<string, unknown>} [workerEnv]
 * @returns {Set<string>}
 */
export function getAllowedOrigins(request, workerEnv = {}) {
  const configuredAppUrl = readConfigString(workerEnv, 'NEXT_PUBLIC_APP_URL');
  const configuredOrigin = parseOrigin(configuredAppUrl);

  const environment = String(
    readConfigString(workerEnv, 'ENVIRONMENT', readConfigString(workerEnv, 'NODE_ENV', 'development')) ||
      'development'
  )
    .trim()
    .toLowerCase();
  const isProduction = environment === 'production';

  const isLoopbackRequest = (() => {
    const hostnames = [];
    try {
      hostnames.push(new URL(request?.url).hostname.toLowerCase());
    } catch {
      // Ignore malformed request URL; fall through to Host header check.
    }
    const hostHeaderHostname = extractHostnameFromHostHeader(request?.headers?.get('host'));
    if (hostHeaderHostname) {
      hostnames.push(hostHeaderHostname);
    }
    return hostnames.some((hostname) =>
      ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname)
    );
  })();

  if (isProduction && configuredOrigin && !isLoopbackRequest) {
    return new Set([configuredOrigin]);
  }

  const allowed = new Set();

  const requestUrlOrigin = parseOrigin(request?.url);
  if (requestUrlOrigin) {
    allowed.add(requestUrlOrigin);
  }

  const trustProxyHeaders = readConfigString(workerEnv, 'TRUST_PROXY_HEADERS') === 'true';
  const forwardedHost = trustProxyHeaders
    ? request?.headers?.get('x-forwarded-host')?.split(',')[0]?.trim()
    : null;
  const host = forwardedHost || request?.headers?.get('host')?.trim();
  if (host) {
    const forwardedProto = trustProxyHeaders
      ? request?.headers?.get('x-forwarded-proto')?.split(',')[0]?.trim()
      : null;
    const requestProto = requestUrlOrigin?.startsWith('https://') ? 'https' : 'http';
    const proto =
      forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : requestProto;
    const hostOrigin = parseOrigin(`${proto}://${host}`);
    if (hostOrigin) {
      allowed.add(hostOrigin);
    }
  }

  if (configuredOrigin) {
    allowed.add(configuredOrigin);
  }

  return allowed;
}

/**
 * Enforce Same-Origin / CSRF validation for mutating HTTP requests (`POST`, `PUT`, `PATCH`, `DELETE`).
 * Returns `null` when allowed, or a `403 CSRF_ORIGIN_MISMATCH` Response when rejected.
 *
 * @param {Request} request
 * @param {{ workerEnv?: Record<string, unknown>, requestId?: string }} [options]
 * @returns {Response | null}
 */
export function assertSameOrigin(request, options = {}) {
  const method = (request?.method || 'GET').toUpperCase();
  if (SAFE_HTTP_METHODS.has(method)) {
    return null;
  }

  const originHeader = request?.headers?.get('origin');
  const refererHeader = request?.headers?.get('referer');

  // When Origin is explicitly supplied (even "null"), never fall back to Referer.
  const candidateOrigin =
    originHeader !== null && originHeader !== undefined
      ? parseOrigin(originHeader)
      : parseOrigin(refererHeader);

  if (!candidateOrigin) {
    return jsonError('CSRF_ORIGIN_MISMATCH', 'Cross-origin or missing Origin header is not permitted.', {
      status: 403,
      requestId: options.requestId,
    });
  }

  const allowedOrigins = getAllowedOrigins(request, options.workerEnv);
  if (!allowedOrigins.has(candidateOrigin)) {
    return jsonError('CSRF_ORIGIN_MISMATCH', 'Request origin does not match application origin.', {
      status: 403,
      requestId: options.requestId,
    });
  }

  return null;
}
