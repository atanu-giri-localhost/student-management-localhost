import { WorkerBindingError } from '@/lib/cloudflare/bindings';
import { createRequestId, jsonError } from '@/lib/http/response';

/**
 * Wrap a Next.js App Router API Route Handler with consistent `requestId` correlation,
 * `WorkerBindingError` -> `503 DB_UNAVAILABLE` hiding internal binding names,
 * domain service error mapping, and sanitized fallback `500`/`503` JSON error envelopes.
 *
 * @param {(request: Request, context: unknown, helpers: { requestId: string }) => Promise<Response>} handler
 * @param {{
 *   fallbackCode?: string,
 *   fallbackMessage?: string,
 *   fallbackStatus?: number,
 *   mapError?: (error: unknown, requestId: string) => Response | null | undefined,
 * }} [options]
 * @returns {(request: Request, context?: unknown) => Promise<Response>}
 */
export function withApiHandler(handler, options = {}) {
  const {
    fallbackCode = 'INTERNAL_ERROR',
    fallbackMessage = 'An unexpected error occurred.',
    fallbackStatus = 500,
    mapError,
  } = options;

  return async function wrappedRouteHandler(request, context) {
    const requestId = createRequestId(request);

    try {
      return await handler(request, context, { requestId });
    } catch (error) {
      if (typeof mapError === 'function') {
        const mapped = mapError(error, requestId);
        if (mapped instanceof Response) {
          return mapped;
        }
      }

      if (error instanceof WorkerBindingError) {
        return jsonError('DB_UNAVAILABLE', 'Database service is unavailable.', {
          status: 503,
          requestId,
        });
      }

      if (
        error &&
        typeof error === 'object' &&
        typeof error.code === 'string' &&
        typeof error.status === 'number' &&
        error.status >= 400 &&
        error.status < 600
      ) {
        const headers = new Headers();
        if (typeof error.extra?.retryAfterSeconds === 'number') {
          headers.set('Retry-After', String(error.extra.retryAfterSeconds));
        }
        return jsonError(error.code, error.message || fallbackMessage, {
          status: error.status,
          details: Array.isArray(error.details) ? error.details : [],
          requestId,
          headers,
        });
      }

      console.error(
        JSON.stringify({
          level: 'ERROR',
          event: 'API_ROUTE_ERROR',
          requestId,
          code: fallbackCode,
          errorName: error?.name ?? 'Error',
          message: String(error?.message || 'Unhandled route error').slice(0, 200),
        })
      );

      return jsonError(fallbackCode, fallbackMessage, {
        status: fallbackStatus,
        requestId,
      });
    }
  };
}
