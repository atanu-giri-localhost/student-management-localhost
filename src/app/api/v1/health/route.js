import { requireAuth, requireRole } from '@/lib/auth/session';
import { getAllDomainDbs } from '@/lib/cloudflare/bindings';
import { withApiHandler } from '@/lib/http/api-handler';
import { jsonError, jsonOk } from '@/lib/http/response';

/**
 * Health check Route Handler (`GET /api/v1/health`).
 * - Default (or `?scope=live`): Lightweight Worker liveness check (`{ ok: true }`, no D1 queries).
 * - `?scope=ready`: Authenticated Admin (`SUPER_ADMIN` / `COACHING_ADMIN`) readiness check
 *   executing `SELECT 1 AS ok` in parallel across all 8 D1 bindings (`Cache-Control: private, no-store`).
 * Never exposes database IDs, raw SQL errors, or internal stack traces.
 *
 * @param {Request} request
 * @returns {Promise<Response>}
 */
export const GET = withApiHandler(
  async (request, _context, { requestId }) => {
    const url = new URL(request.url);
    const scope = url.searchParams.get('scope');

    if (scope !== 'ready') {
      return jsonOk(
        {
          ok: true,
          status: 'ok',
          mode: 'liveness',
        },
        { requestId }
      );
    }

    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const permissionError = requireRole(auth.session, ['SUPER_ADMIN', 'COACHING_ADMIN'], requestId);
    if (permissionError) return permissionError;

    try {
      const dbs = getAllDomainDbs(auth.workerEnv);
      const entries = Object.entries(dbs);

      const results = await Promise.all(
        entries.map(([, db]) => db.prepare('SELECT 1 AS ok').first())
      );

      const allHealthy = results.every((result) => result && result.ok === 1);
      if (!allHealthy) {
        return jsonError('DB_UNHEALTHY', 'Database connectivity check failed.', {
          status: 503,
          requestId,
        });
      }

      return jsonOk(
        {
          ok: true,
          status: 'ok',
          mode: 'readiness',
          databases: 'connected',
          checkedBindings: entries.length,
        },
        { requestId }
      );
    } catch {
      return jsonError('DB_UNAVAILABLE', 'Database service is unavailable.', {
        status: 503,
        requestId,
      });
    }
  },
  {
    fallbackCode: 'DB_UNAVAILABLE',
    fallbackMessage: 'Database service is unavailable.',
    fallbackStatus: 503,
  }
);
