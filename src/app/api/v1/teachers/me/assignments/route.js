import { requireAuth, requireRole } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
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
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const roleError = requireRole(
    auth.session,
    ['TEACHER', 'SUPER_ADMIN', 'COACHING_ADMIN'],
    requestId
  );
  if (roleError) return roleError;

  const academicSessionId = new URL(request.url).searchParams.get('academicSessionId') || undefined;

  try {
    const dbAcademics = getDomainDb(auth.workerEnv, D1_BINDINGS.ACADEMICS);
    const assignments = await getMyTeacherAssignmentsService(
      dbAcademics,
      auth.session,
      academicSessionId
    );
    return jsonOk(assignments, { requestId });
  } catch (error) {
    if (error instanceof TeachersServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('TEACHER_ASSIGNMENTS_FETCH_FAILED', 'Unable to fetch your assignments.', {
      status: 500,
      requestId,
    });
  }
}