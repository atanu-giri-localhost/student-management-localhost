import { getClientIp, requireAuth } from '@/lib/auth/session';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { assertCanManageAdmissionQueries } from '@/modules/admission-queries/admission-queries.permissions';
import {
  admissionQueryIdSchema,
  MAX_BODY_BYTES,
  updateAdmissionQuerySchema,
} from '@/modules/admission-queries/admission-queries.schemas';
import {
  deleteAdmissionQueryService,
  updateAdmissionQueryService,
} from '@/modules/admission-queries/admission-queries.service';

/**
 * Update an admission enquiry's status or admin notes (`PATCH /api/v1/admission-queries/[id]`).
 * Strictly `SUPER_ADMIN` only.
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

    const permissionError = assertCanManageAdmissionQueries(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = admissionQueryIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid admission query ID.', {
        status: 400,
        requestId,
      });
    }

    const parsedBody = await parseJsonBody(request, updateAdmissionQuerySchema, requestId, {
      maxBytes: MAX_BODY_BYTES,
    });
    if (!parsedBody.ok) return parsedBody.response;

    const updated = await updateAdmissionQueryService({
      env: auth.workerEnv,
      id: parsedId.data,
      payload: parsedBody.data,
      actorSession: auth.session,
      clientIp: getClientIp(request, auth.workerEnv),
      requestId,
    });

    return jsonOk(updated, { requestId });
  },
  {
    fallbackCode: 'ADMISSION_QUERY_UPDATE_FAILED',
    fallbackMessage: 'Unable to update admission query.',
    fallbackStatus: 500,
  }
);

/**
 * Permanently delete an admission enquiry (`DELETE /api/v1/admission-queries/[id]`).
 * Strictly `SUPER_ADMIN` only.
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

    const permissionError = assertCanManageAdmissionQueries(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = admissionQueryIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid admission query ID.', {
        status: 400,
        requestId,
      });
    }

    const deleted = await deleteAdmissionQueryService({
      env: auth.workerEnv,
      id: parsedId.data,
      actorSession: auth.session,
      clientIp: getClientIp(request, auth.workerEnv),
      requestId,
    });

    return jsonOk(deleted, { requestId });
  },
  {
    fallbackCode: 'ADMISSION_QUERY_DELETE_FAILED',
    fallbackMessage: 'Unable to delete admission query.',
    fallbackStatus: 500,
  }
);
