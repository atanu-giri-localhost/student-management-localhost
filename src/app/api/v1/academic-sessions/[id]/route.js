import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import {
  assertCanManageAcademics,
  assertCanReadAcademics,
} from '@/modules/academics/academics.permissions';
import {
  academicSessionIdSchema,
  updateAcademicSessionSchema,
} from '@/modules/academics/academics.schemas';
import {
  AcademicsServiceError,
  getAcademicSessionByIdService,
  updateAcademicSessionService,
} from '@/modules/academics/academics.service';

export async function GET(request, context) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const permissionError = assertCanReadAcademics(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = academicSessionIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid academic session ID.', {
        status: 400,
        requestId,
      });
    }

    const dbAcademics = getDomainDb(auth.workerEnv, D1_BINDINGS.ACADEMICS);
    const academicSession = await getAcademicSessionByIdService(dbAcademics, parsedId.data);
    return jsonOk(academicSession, { requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof AcademicsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('ACADEMIC_SESSION_FETCH_FAILED', 'Unable to fetch academic session.', {
      status: 500,
      requestId,
    });
  }
}

export async function PATCH(request, context) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageAcademics(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = academicSessionIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid academic session ID.', {
        status: 400,
        requestId,
      });
    }

    const parsedBody = await parseJsonBody(request, updateAcademicSessionSchema, requestId);
    if (!parsedBody.ok) return parsedBody.response;

    const dbAcademics = getDomainDb(auth.workerEnv, D1_BINDINGS.ACADEMICS);
    const updated = await updateAcademicSessionService(
      dbAcademics,
      auth.workerEnv,
      auth.session,
      parsedId.data,
      parsedBody.data,
      {
        clientIp: getClientIp(request),
        requestId,
      }
    );
    return jsonOk(updated, { requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof AcademicsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('ACADEMIC_SESSION_UPDATE_FAILED', 'Unable to update academic session.', {
      status: 500,
      requestId,
    });
  }
}
