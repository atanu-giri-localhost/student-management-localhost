import { getClientIp, requireAuth } from '@/lib/auth/session';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import {
  assertCanManageNotices,
  assertCanReadNotices,
} from '@/modules/notices/notices.permissions';
import {
  MAX_NOTICE_BODY_BYTES,
  noticeIdSchema,
  updateNoticeSchema,
} from '@/modules/notices/notices.schemas';
import {
  deleteNoticeService,
  getNoticeByIdService,
  updateNoticeService,
} from '@/modules/notices/notices.service';

/**
 * Retrieve a single notice (`GET /api/v1/notices/[id]`).
 * Returns `404` when missing or outside caller's RBAC/expiry/fee-wall scope.
 *
 * @param {Request} request
 * @param {{ params?: Promise<{ id?: string }> | { id?: string } }} context
 */
export const GET = withApiHandler(
  async (request, context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const permissionError = assertCanReadNotices(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = noticeIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid notice ID.', {
        status: 400,
        requestId,
      });
    }

    const notice = await getNoticeByIdService({
      dbIdentity: auth.identityDb,
      session: auth.session,
      id: parsedId.data,
    });

    return jsonOk(notice, { requestId });
  },
  {
    fallbackCode: 'NOTICE_FETCH_FAILED',
    fallbackMessage: 'Unable to load notice.',
    fallbackStatus: 500,
  }
);

/**
 * Update a notice (`PATCH /api/v1/notices/[id]`).
 * Strictly `SUPER_ADMIN` and `COACHING_ADMIN`.
 *
 * @param {Request} request
 * @param {{ params?: Promise<{ id?: string }> | { id?: string } }} context
 */
export const PATCH = withApiHandler(
  async (request, context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageNotices(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = noticeIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid notice ID.', {
        status: 400,
        requestId,
      });
    }

    const parsedBody = await parseJsonBody(request, updateNoticeSchema, requestId, {
      maxBytes: MAX_NOTICE_BODY_BYTES,
    });
    if (!parsedBody.ok) return parsedBody.response;

    const updated = await updateNoticeService({
      dbIdentity: auth.identityDb,
      actorSession: auth.session,
      id: parsedId.data,
      payload: parsedBody.data,
      clientIp: getClientIp(request, auth.workerEnv),
      requestId,
    });

    return jsonOk(updated, { requestId });
  },
  {
    fallbackCode: 'NOTICE_UPDATE_FAILED',
    fallbackMessage: 'Unable to update notice.',
    fallbackStatus: 500,
  }
);

/**
 * Permanently delete a notice (`DELETE /api/v1/notices/[id]`).
 * Strictly `SUPER_ADMIN` and `COACHING_ADMIN`.
 *
 * @param {Request} request
 * @param {{ params?: Promise<{ id?: string }> | { id?: string } }} context
 */
export const DELETE = withApiHandler(
  async (request, context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageNotices(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = noticeIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid notice ID.', {
        status: 400,
        requestId,
      });
    }

    const deleted = await deleteNoticeService({
      dbIdentity: auth.identityDb,
      actorSession: auth.session,
      id: parsedId.data,
      clientIp: getClientIp(request, auth.workerEnv),
      requestId,
    });

    return jsonOk(deleted, { requestId });
  },
  {
    fallbackCode: 'NOTICE_DELETE_FAILED',
    fallbackMessage: 'Unable to delete notice.',
    fallbackStatus: 500,
  }
);
