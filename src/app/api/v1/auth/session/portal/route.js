import { requireAuth } from '@/lib/auth/session';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { switchPortalSchema } from '@/modules/auth/auth.schemas';
import { switchSessionPortalService } from '@/modules/auth/auth.service';

/**
 * Switch the authenticated caller's active portal (`POST /api/v1/auth/session/portal`).
 * Verifies the caller actually holds a matching assigned role before updating `sessions.active_role`.
 *
 * @param {Request} request
 */
export const POST = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const parsed = await parseJsonBody(request, switchPortalSchema, requestId);
    if (!parsed.ok) return parsed.response;

    const data = await switchSessionPortalService(auth.identityDb, auth.workerEnv, {
      session: auth.session,
      portal: parsed.data.portal,
    });
    return jsonOk(data, { requestId });
  },
  {
    fallbackCode: 'AUTH_PORTAL_SWITCH_FAILED',
    fallbackMessage: 'Unable to switch active portal.',
    fallbackStatus: 503,
  }
);
