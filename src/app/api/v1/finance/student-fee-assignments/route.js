import { requireAuth } from '@/lib/auth/session';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonOk, jsonPaginated } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { toStudentFeeAssignmentDto } from '@/modules/finance/finance.dto';
import { assertCanManageFinance } from '@/modules/finance/finance.permissions';
import {
  createStudentFeeAssignmentSchema,
  listStudentFeeAssignmentsQuerySchema,
} from '@/modules/finance/finance.schemas';
import {
  createStudentFeeAssignmentService,
  listStudentFeeAssignmentsService,
} from '@/modules/finance/finance.service';
import {
  buildAuditMeta,
  handleFinanceError,
  parseQueryParams,
  resolveFinanceDb,
} from '../_lib';

export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const forbidden = assertCanManageFinance(auth.session, requestId);
  if (forbidden) return forbidden;

  try {
    const query = parseQueryParams(request, listStudentFeeAssignmentsQuerySchema, requestId);
    if (!query.ok) return query.response;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    const result = await listStudentFeeAssignmentsService(dbRes.db, query.data, auth.workerEnv);
    return jsonPaginated(
      result.assignments.map(toStudentFeeAssignmentDto),
      { page: query.data.page, pageSize: query.data.pageSize, total: result.total },
      { requestId }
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

  const forbidden = assertCanManageFinance(auth.session, requestId);
  if (forbidden) return forbidden;

  try {
    const body = await parseJsonBody(request, createStudentFeeAssignmentSchema, requestId);
    if (!body.ok) return body.response;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    const created = await createStudentFeeAssignmentService(
      dbRes.db,
      auth.workerEnv,
      auth.session,
      body.data,
      buildAuditMeta(request, requestId)
    );
    return jsonOk(toStudentFeeAssignmentDto(created), { status: 201, requestId });
  } catch (err) {
    return handleFinanceError(err, requestId);
  }
}
