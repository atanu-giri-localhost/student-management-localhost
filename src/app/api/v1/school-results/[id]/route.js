import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { toSchoolResultDto } from '@/modules/school-results/school-results.dto';
import {
  assertCanManageSchoolResults,
  assertCanReadSchoolResultRecord,
} from '@/modules/school-results/school-results.permissions';
import {
  schoolResultIdSchema,
  updateSchoolResultSchema,
} from '@/modules/school-results/school-results.schemas';
import {
  deleteSchoolResultService,
  getSchoolResultByIdService,
  hydrateSchoolResults,
  updateSchoolResultService,
} from '@/modules/school-results/school-results.service';

export const GET = withApiHandler(
  async (request, context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const params = await context?.params;
    const parsedId = schoolResultIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid school result ID.', {
        status: 400,
        requestId,
      });
    }

    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const existing = await getSchoolResultByIdService(dbPerformance, parsedId.data);

    const permissionError = await assertCanReadSchoolResultRecord(
      auth.workerEnv,
      auth.session,
      existing,
      requestId
    );
    if (permissionError) return permissionError;

    const [hydrated] = await hydrateSchoolResults(auth.workerEnv, [existing]);
    return jsonOk(toSchoolResultDto(hydrated, auth.session), { requestId });
  },
  {
    fallbackCode: 'SCHOOL_RESULT_FETCH_FAILED',
    fallbackMessage: 'Unable to fetch school result.',
  }
);

export const PATCH = withApiHandler(
  async (request, context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageSchoolResults(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = schoolResultIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid school result ID.', {
        status: 400,
        requestId,
      });
    }

    const parsedBody = await parseJsonBody(request, updateSchoolResultSchema, requestId);
    if (!parsedBody.ok) return parsedBody.response;

    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const updated = await updateSchoolResultService(
      dbPerformance,
      auth.workerEnv,
      auth.session,
      parsedId.data,
      parsedBody.data,
      {
        clientIp: getClientIp(request, auth.workerEnv),
        requestId,
      }
    );

    return jsonOk(toSchoolResultDto(updated, auth.session), { requestId });
  },
  {
    fallbackCode: 'SCHOOL_RESULT_UPDATE_FAILED',
    fallbackMessage: 'Unable to update school result.',
  }
);

export const DELETE = withApiHandler(
  async (request, context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageSchoolResults(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = schoolResultIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid school result ID.', {
        status: 400,
        requestId,
      });
    }

    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const deleted = await deleteSchoolResultService(
      dbPerformance,
      auth.session,
      parsedId.data,
      {
        clientIp: getClientIp(request, auth.workerEnv),
        requestId,
      }
    );

    return jsonOk(deleted, { requestId });
  },
  {
    fallbackCode: 'SCHOOL_RESULT_DELETE_FAILED',
    fallbackMessage: 'Unable to delete school result.',
  }
);
