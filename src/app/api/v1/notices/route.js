import { getClientIp, requireAuth } from '@/lib/auth/session';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonError, jsonOk, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues, parseJsonBody } from '@/lib/validation/common';
import {
  assertCanManageNotices,
  assertCanReadNotices,
} from '@/modules/notices/notices.permissions';
import {
  createNoticeSchema,
  listNoticesQuerySchema,
  MAX_NOTICE_BODY_BYTES,
} from '@/modules/notices/notices.schemas';
import { createNoticeService, listNoticesService } from '@/modules/notices/notices.service';

/**
 * List notices (`GET /api/v1/notices`).
 * - `SUPER_ADMIN` / `COACHING_ADMIN`: all notices + global `meta.counts`.
 * - `TEACHER` / `PARENT` / `STUDENT`: strictly `PUBLISHED`, unexpired, audience-scoped.
 * - `STUDENT`: always excludes `category = 'FEE'`.
 *
 * @param {Request} request
 */
export const GET = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const permissionError = assertCanReadNotices(auth.session, requestId);
    if (permissionError) return permissionError;

    const url = new URL(request.url);
    const parsed = listNoticesQuerySchema.safeParse({
      page: url.searchParams.get('page') ?? undefined,
      pageSize: url.searchParams.get('pageSize') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
      audience: url.searchParams.get('audience') ?? undefined,
      category: url.searchParams.get('category') ?? undefined,
      search: url.searchParams.get('search') ?? undefined,
      includeExpired: url.searchParams.get('includeExpired') ?? undefined,
    });
    if (!parsed.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid notice filter parameters.', {
        status: 400,
        details: formatZodIssues(parsed.error),
        requestId,
      });
    }

    const { total, items, isAdmin, counts } = await listNoticesService({
      dbIdentity: auth.identityDb,
      session: auth.session,
      query: parsed.data,
    });

    return jsonPaginated(
      items,
      { page: parsed.data.page, pageSize: parsed.data.pageSize, total },
      isAdmin ? { requestId, meta: { counts } } : { requestId }
    );
  },
  {
    fallbackCode: 'NOTICE_LIST_FAILED',
    fallbackMessage: 'Unable to load notices.',
    fallbackStatus: 500,
  }
);

/**
 * Create a notice (`POST /api/v1/notices`).
 * Strictly `SUPER_ADMIN` and `COACHING_ADMIN`.
 *
 * @param {Request} request
 */
export const POST = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageNotices(auth.session, requestId);
    if (permissionError) return permissionError;

    const parsedBody = await parseJsonBody(request, createNoticeSchema, requestId, {
      maxBytes: MAX_NOTICE_BODY_BYTES,
    });
    if (!parsedBody.ok) return parsedBody.response;

    const created = await createNoticeService({
      dbIdentity: auth.identityDb,
      actorSession: auth.session,
      payload: parsedBody.data,
      clientIp: getClientIp(request, auth.workerEnv),
      requestId,
    });

    return jsonOk(created, { status: 201, requestId });
  },
  {
    fallbackCode: 'NOTICE_CREATE_FAILED',
    fallbackMessage: 'Unable to create notice.',
    fallbackStatus: 500,
  }
);
