import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues, parseJsonBody } from '@/lib/validation/common';
import { assertCanManageParents } from '@/modules/parents/parents.permissions';
import { createParentProfileSchema, listParentsQuerySchema } from '@/modules/parents/parents.schemas';
import { createParentProfileService, listParentsService, ParentsServiceError } from '@/modules/parents/parents.service';

/**
 * List parent profiles (`GET /api/v1/parents`) — Admin only.
 *
 * @param {Request} request
 */
export async function GET(request) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const permissionError = assertCanManageParents(auth.session, requestId);
    if (permissionError) return permissionError;

    const sp = new URL(request.url).searchParams;
    const parsed = listParentsQuerySchema.safeParse({
      page: sp.get('page') ?? undefined,
      pageSize: sp.get('pageSize') ?? undefined,
      search: sp.get('search') ?? undefined,
    });
    if (!parsed.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid parent list query parameters.', {
        status: 400,
        details: formatZodIssues(parsed.error),
        requestId,
      });
    }

    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const { parents, total } = await listParentsService(dbStudents, parsed.data);
    return jsonPaginated(
      parents,
      { page: parsed.data.page, pageSize: parsed.data.pageSize, total },
      { requestId }
    );
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof ParentsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('PARENTS_LIST_FAILED', 'Unable to list parent profiles.', {
      status: 500,
      requestId,
    });
  }
}

export async function POST(request) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageParents(auth.session, requestId);
    if (permissionError) return permissionError;

    const parsed = await parseJsonBody(request, createParentProfileSchema, requestId);
    if (!parsed.ok) return parsed.response;

    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const parent = await createParentProfileService(
      dbStudents,
      auth.workerEnv,
      auth.session,
      parsed.data,
      { clientIp: getClientIp(request), requestId }
    );
    return jsonOk(parent, { status: 201, requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof ParentsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('PARENT_CREATE_FAILED', 'Unable to create parent profile.', {
      status: 500,
      requestId,
    });
  }
}
