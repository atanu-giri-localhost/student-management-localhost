import { requireAuth, requireRole } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { uuidSchema } from '@/lib/validation/common';
import {
  getMyTeacherAssignmentsService,
  TeachersServiceError,
} from '@/modules/teachers/teachers.service';

/**
 * List the authenticated teacher's active class/subject assignments
 * (`GET /api/v1/teachers/me/assignments`). Defaults to the active academic session.
 *
 * @param {Request} request
 */
export async function GET(request) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const roleError = requireRole(
      auth.session,
      ['TEACHER', 'SUPER_ADMIN', 'COACHING_ADMIN'],
      requestId
    );
    if (roleError) return roleError;

    const rawSessionId = new URL(request.url).searchParams.get('academicSessionId');
    let academicSessionId;
    if (rawSessionId) {
      const parsedSessionId = uuidSchema.safeParse(rawSessionId);
      if (!parsedSessionId.success) {
        return jsonError('VALIDATION_ERROR', 'Invalid academicSessionId parameter.', {
          status: 400,
          requestId,
        });
      }
      academicSessionId = parsedSessionId.data;
    }

    const dbAcademics = getDomainDb(auth.workerEnv, D1_BINDINGS.ACADEMICS);
    const assignments = await getMyTeacherAssignmentsService(
      dbAcademics,
      auth.session,
      academicSessionId
    );
    return jsonOk(assignments, { requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof TeachersServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('TEACHER_ASSIGNMENTS_FETCH_FAILED', 'Unable to fetch your assignments.', {
      status: 500,
      requestId,
    });
  }
}