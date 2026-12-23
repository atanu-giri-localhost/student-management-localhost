import { requireAuth } from '@/lib/auth/session';
import { withApiHandler } from '@/lib/http/api-handler';
import { jsonError, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues } from '@/lib/validation/common';
import { assertCanManageAdmissionQueries } from '@/modules/admission-queries/admission-queries.permissions';
import { listAdmissionQueriesQuerySchema } from '@/modules/admission-queries/admission-queries.schemas';
import { listAdmissionQueriesService } from '@/modules/admission-queries/admission-queries.service';

/**
 * List admission enquiries for `SUPER_ADMIN` review (`GET /api/v1/admission-queries`).
 *
 * @param {Request} request
 */
export const GET = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const permissionError = assertCanManageAdmissionQueries(auth.session, requestId);
    if (permissionError) return permissionError;

    const url = new URL(request.url);
    const parsed = listAdmissionQueriesQuerySchema.safeParse({
      page: url.searchParams.get('page') ?? undefined,
      pageSize: url.searchParams.get('pageSize') ?? undefined,
      search: url.searchParams.get('search') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
    });
    if (!parsed.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid admission query filter parameters.', {
        status: 400,
        details: formatZodIssues(parsed.error),
        requestId,
      });
    }

    const { total, items, counts } = await listAdmissionQueriesService({
      env: auth.workerEnv,
      query: parsed.data,
    });

    return jsonPaginated(
      items,
      { page: parsed.data.page, pageSize: parsed.data.pageSize, total },
      { requestId, meta: { counts } }
    );
  },
  {
    fallbackCode: 'ADMISSION_QUERY_LIST_FAILED',
    fallbackMessage: 'Unable to load admission queries.',
    fallbackStatus: 500,
  }
);
