import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { assertCanManageStudents } from '@/modules/students/students.permissions';
import { bulkPromoteEnrollmentsSchema } from '@/modules/students/students.schemas';
import {
  bulkPromoteEnrollmentsService,
  StudentsServiceError,
} from '@/modules/students/students.service';

export async function POST(request) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageStudents(auth.session, requestId);
    if (permissionError) return permissionError;

    const parsedBody = await parseJsonBody(request, bulkPromoteEnrollmentsSchema, requestId);
    if (!parsedBody.ok) return parsedBody.response;

    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const result = await bulkPromoteEnrollmentsService(
      dbStudents,
      auth.workerEnv,
      auth.session,
      parsedBody.data,
      { clientIp: getClientIp(request), requestId }
    );
    return jsonOk(result, { status: 201, requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof StudentsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('ENROLLMENT_BULK_PROMOTE_FAILED', 'Unable to upgrade student enrollments.', {
      status: 500,
      requestId,
    });
  }
}
