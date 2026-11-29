import { requireAuth } from '@/lib/auth/session';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { switchPortalSchema } from '@/modules/auth/auth.schemas';
import { AuthServiceError, switchSessionPortalService } from '@/modules/auth/auth.service';

/**
 * Switch the authenticated caller's active portal (`POST /api/v1/auth/session/portal`).
 * Verifies the caller actually holds a matching assigned role before updating `sessions.active_role`.
 *
 * @param {Request} request
 */
export async function POST(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, switchPortalSchema, requestId);
  if (!parsed.ok) return parsed.response;

  try {
    const data = await switchSessionPortalService(auth.identityDb, auth.workerEnv, {
      session: auth.session,
      portal: parsed.data.portal,
    });
    return jsonOk(data, { requestId });
  } catch (error) {
    if (error instanceof AuthServiceError) {
      return jsonError(error.code, error.message, {
        status: error.status,
        requestId,
      });
    }

    return jsonError('AUTH_PORTAL_SWITCH_FAILED', 'Unable to switch active portal.', {
      status: 503,
      requestId,
    });
  }
}
