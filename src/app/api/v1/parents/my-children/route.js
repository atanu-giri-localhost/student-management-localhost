import { requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { assertIsAuthenticatedParent } from '@/modules/parents/parents.permissions';
import { getMyChildrenService, ParentsServiceError } from '@/modules/parents/parents.service';

export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const permissionError = assertIsAuthenticatedParent(auth.session, requestId);
  if (permissionError) return permissionError;

  try {
    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const children = await getMyChildrenService(dbStudents, auth.session.profiles.parentProfileId);

    return jsonOk(children, { requestId });
  } catch (error) {
    if (error instanceof ParentsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    if (error?.name === 'WorkerBindingError') {
      return jsonError('SERVICE_UNAVAILABLE', 'Students database is unavailable.', {
        status: 503,
        requestId,
      });
    }
    return jsonError('MY_CHILDREN_FETCH_FAILED', 'Unable to fetch linked children.', {
      status: 500,
      requestId,
    });
  }
}
