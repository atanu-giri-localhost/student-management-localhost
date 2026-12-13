import { getClientIp, requireAuth } from '@/lib/auth/session';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues, parseJsonBody } from '@/lib/validation/common';
import { toTeacherPaymentDto } from '@/modules/finance/finance.dto';
import {
  assertCanManageFinance,
  assertCanReadTeacherPayments,
  getEffectiveFinanceRoles,
} from '@/modules/finance/finance.permissions';
import {
  createTeacherPaymentSchema,
  listTeacherPaymentsQuerySchema,
} from '@/modules/finance/finance.schemas';
import {
  createTeacherPaymentService,
  isIdempotentReplay,
  listTeacherPaymentsService,
} from '@/modules/finance/finance.service';
import { handleFinanceError, resolveFinanceDb } from '../_lib';

export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const basePermissionError = assertCanReadTeacherPayments(auth.session, undefined, requestId);
  if (basePermissionError) return basePermissionError;

  try {
    const sp = new URL(request.url).searchParams;
    const parsedQuery = listTeacherPaymentsQuerySchema.safeParse({
      page: sp.get('page') ?? undefined,
      pageSize: sp.get('pageSize') ?? undefined,
      teacherProfileId: sp.get('teacherProfileId') ?? undefined,
      billingMonth: sp.get('billingMonth') ?? undefined,
      billingYear: sp.get('billingYear') ?? undefined,
      status: sp.get('status') ?? undefined,
    });

    if (!parsedQuery.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid teacher payment query parameters.', {
        status: 400,
        details: formatZodIssues(parsedQuery.error),
        requestId,
      });
    }

    const permissionError = assertCanReadTeacherPayments(
      auth.session,
      parsedQuery.data.teacherProfileId,
      requestId
    );
    if (permissionError) return permissionError;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    const roles = getEffectiveFinanceRoles(auth.session);
    const isAdmin = roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');
    const effectiveQuery = isAdmin
      ? parsedQuery.data
      : {
          ...parsedQuery.data,
          teacherProfileId: auth.session.profiles.teacherProfileId,
        };

    const { total, totalPostedPaise, payments } = await listTeacherPaymentsService(
      dbRes.db,
      auth.workerEnv,
      effectiveQuery
    );
    return jsonPaginated(
      payments.map((p) => toTeacherPaymentDto(p, auth.session)),
      { page: parsedQuery.data.page, pageSize: parsedQuery.data.pageSize, total },
      { requestId, meta: { totalPostedPaise } }
    );
  } catch (err) {
    return handleFinanceError(err, requestId);
  }
}

export async function POST(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
  if (csrfError) return csrfError;

  const permissionError = assertCanManageFinance(auth.session, requestId);
  if (permissionError) return permissionError;

  try {
    const parsedBody = await parseJsonBody(request, createTeacherPaymentSchema, requestId);
    if (!parsedBody.ok) return parsedBody.response;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    const payment = await createTeacherPaymentService(
      dbRes.db,
      auth.workerEnv,
      auth.session,
      parsedBody.data,
      { clientIp: getClientIp(request), requestId }
    );
    return jsonOk(toTeacherPaymentDto(payment, auth.session), {
      status: isIdempotentReplay(payment) ? 200 : 201,
      requestId,
    });
  } catch (err) {
    return handleFinanceError(err, requestId);
  }
}
