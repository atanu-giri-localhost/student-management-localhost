import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonError, jsonOk, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues, parseJsonBody } from '@/lib/validation/common';
import { toSchoolResultDto } from '@/modules/school-results/school-results.dto';
import {
  assertCanManageSchoolResults,
  resolveSchoolResultsReadScope,
} from '@/modules/school-results/school-results.permissions';
import {
  createSchoolResultSchema,
  listSchoolResultsQuerySchema,
} from '@/modules/school-results/school-results.schemas';
import {
  createSchoolResultService,
  listSchoolResultsService,
} from '@/modules/school-results/school-results.service';

function readParam(searchParams, key) {
  const value = searchParams.get(key);
  if (value === null || value === '') {
    return undefined;
  }
  return value;
}

export const GET = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const sp = new URL(request.url).searchParams;
    const parsedQuery = listSchoolResultsQuerySchema.safeParse({
      page: readParam(sp, 'page'),
      pageSize: readParam(sp, 'pageSize'),
      academicSessionId: readParam(sp, 'academicSessionId'),
      classId: readParam(sp, 'classId'),
      studentId: readParam(sp, 'studentId'),
      termType: readParam(sp, 'termType'),
      search: readParam(sp, 'search'),
    });
    if (!parsedQuery.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid school results list query parameters.', {
        status: 400,
        details: formatZodIssues(parsedQuery.error),
        requestId,
      });
    }

    const scopeResult = await resolveSchoolResultsReadScope(
      auth.workerEnv,
      auth.session,
      parsedQuery.data,
      requestId
    );
    if (!scopeResult.ok) return scopeResult.response;

    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const { results, total } = await listSchoolResultsService(
      dbPerformance,
      auth.workerEnv,
      parsedQuery.data,
      scopeResult.scope
    );

    return jsonPaginated(
      results.map((record) => toSchoolResultDto(record, auth.session)),
      { page: parsedQuery.data.page, pageSize: parsedQuery.data.pageSize, total },
      { requestId }
    );
  },
  {
    fallbackCode: 'SCHOOL_RESULTS_LIST_FAILED',
    fallbackMessage: 'Unable to list school results.',
  }
);

export const POST = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageSchoolResults(auth.session, requestId);
    if (permissionError) return permissionError;

    const parsedBody = await parseJsonBody(request, createSchoolResultSchema, requestId);
    if (!parsedBody.ok) return parsedBody.response;

    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const created = await createSchoolResultService(
      dbPerformance,
      auth.workerEnv,
      auth.session,
      parsedBody.data,
      {
        clientIp: getClientIp(request, auth.workerEnv),
        requestId,
      }
    );

    return jsonOk(toSchoolResultDto(created, auth.session), { status: 201, requestId });
  },
  {
    fallbackCode: 'SCHOOL_RESULT_CREATE_FAILED',
    fallbackMessage: 'Unable to create school result.',
  }
);
