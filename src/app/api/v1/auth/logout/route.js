import {
  buildClearSessionCookieHeader,
  getSessionCookieName,
  requireAuth,
  shouldUseSecureCookie,
} from '@/lib/auth/session';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonOk } from '@/lib/http/response';
import { logoutService } from '@/modules/auth/auth.service';

/**
 * Revoke the caller's active session and clear the session cookie (`POST /api/v1/auth/logout`).
 *
 * @param {Request} request
 */
export const POST = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId, allowPasswordChangePending: true });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const data = await logoutService(auth.identityDb, { sessionId: auth.session.sessionId });
    const clearCookie = buildClearSessionCookieHeader({
      cookieName: getSessionCookieName(auth.workerEnv),
      secure: shouldUseSecureCookie(auth.workerEnv),
    });

    return jsonOk(data, {
      requestId,
      headers: {
        'Set-Cookie': clearCookie,
      },
    });
  },
  {
    fallbackCode: 'AUTH_LOGOUT_FAILED',
    fallbackMessage: 'Unable to complete logout.',
    fallbackStatus: 503,
  }
);
