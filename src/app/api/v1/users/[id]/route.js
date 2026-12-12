import { getClientIp, requireAuth } from '@/lib/auth/session';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { assertCanManageUsers } from '@/modules/users/users.permissions';
import { updateUserSchema, userIdSchema } from '@/modules/users/users.schemas';
import { getUserByIdService, updateUserService } from '@/modules/users/users.service';

/**
 * Fetch user detail by ID (`GET /api/v1/users/[id]`) — restricted to SUPER_ADMIN.
 *
 * @param {Request} request
 * @param {{ params: Promise<{ id: string }> | { id: string } }} context
 */
export const GET = withApiHandler(
  async (request, context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const permissionError = assertCanManageUsers(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = userIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid user ID.', { status: 400, requestId });
    }

    const user = await getUserByIdService(auth.identityDb, parsedId.data, auth.workerEnv);
    return jsonOk(user, { requestId });
  },
  {
    fallbackCode: 'USER_FETCH_FAILED',
    fallbackMessage: 'Unable to fetch user.',
    fallbackStatus: 500,
  }
);

/**
 * Update user phone, email, or roles (`PATCH /api/v1/users/[id]`) — restricted to SUPER_ADMIN.
 *
 * @param {Request} request
 * @param {{ params: Promise<{ id: string }> | { id: string } }} context
 */
export const PATCH = withApiHandler(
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

    const parsedBody = await parseJsonBody(request, updateUserSchema, requestId);
    if (!parsedBody.ok) return parsedBody.response;

    const updated = await updateUserService(
      auth.identityDb,
      auth.session,
      parsedId.data,
      parsedBody.data,
      {
        clientIp: getClientIp(request, auth.workerEnv),
        requestId,
        workerEnv: auth.workerEnv,
      }
    );
    return jsonOk(updated, { requestId });
  },
  {
    fallbackCode: 'USER_UPDATE_FAILED',
    fallbackMessage: 'Unable to update user.',
    fallbackStatus: 500,
  }
);
