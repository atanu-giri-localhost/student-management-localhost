import { getClientIp, requireAuth } from '@/lib/auth/session';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonError, jsonOk } from '@/lib/http/response';
import { assertCanManageUsers } from '@/modules/users/users.permissions';
import { userIdSchema } from '@/modules/users/users.schemas';
import { reactivateUserService } from '@/modules/users/users.service';

/**
 * Reactivate a deactivated user account (`POST /api/v1/users/[id]/reactivate`).
 * Restricted to SUPER_ADMIN (`OD-01`).
 *
 * @param {Request} request
 * @param {{ params: Promise<{ id: string }> | { id: string } }} context
 */
export const POST = withApiHandler(
  async (request, context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageUsers(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = userIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid user ID.', { status: 400, requestId });
    }

    const user = await reactivateUserService(auth.identityDb, auth.session, parsedId.data, {
      clientIp: getClientIp(request, auth.workerEnv),
      requestId,
      workerEnv: auth.workerEnv,
    });
    return jsonOk(user, { requestId });
  },
  {
    fallbackCode: 'USER_REACTIVATE_FAILED',
    fallbackMessage: 'Unable to reactivate user.',
    fallbackStatus: 500,
  }
);
