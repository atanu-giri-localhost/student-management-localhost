import { requireAuth } from '@/lib/auth/session';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { toPaymentDto } from '@/modules/finance/finance.dto';
import {
  assertCanManageFinance,
  assertCanReadStudentFinance,
} from '@/modules/finance/finance.permissions';
import { financeIdSchema } from '@/modules/finance/finance.schemas';
import { FinanceServiceError, getPaymentByIdService } from '@/modules/finance/finance.service';
import {
  assertCanAccessStudentFinanceEndpoint,
  handleFinanceError,
  isParentOnlySession,
  parsePathParam,
  resolveFinanceDb,
  resolveStudentsDb,
} from '../../_lib';

export async function GET(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const feeWall = assertCanAccessStudentFinanceEndpoint(auth.session, requestId);
  if (feeWall) return feeWall;

  const parentOnly = isParentOnlySession(auth.session);
  if (!parentOnly) {
    const forbidden = assertCanManageFinance(auth.session, requestId);
    if (forbidden) return forbidden;
  }

  try {
    const idParam = await parsePathParam(context?.params, 'id', financeIdSchema, requestId);
    if (!idParam.ok) return idParam.response;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    if (parentOnly) {
      const studentsDbRes = resolveStudentsDb(auth.workerEnv, requestId);
      if (!studentsDbRes.ok) return studentsDbRes.response;
      let item;
      try {
        item = await getPaymentByIdService(dbRes.db, idParam.value);
      } catch (err) {
        if (err instanceof FinanceServiceError && err.status === 404) {
          return jsonError('FORBIDDEN', 'You do not have permission to access these financial records.', {
            status: 403,
            requestId,
          });
        }
        throw err;
      }
      const forbidden = await assertCanReadStudentFinance(
        studentsDbRes.db,
        auth.session,
        item.studentId,
        requestId
      );
      if (forbidden) return forbidden;
      return jsonOk(toPaymentDto(item, auth.session), { requestId });
    }

    const item = await getPaymentByIdService(dbRes.db, idParam.value);
    return jsonOk(toPaymentDto(item, auth.session), { requestId });
  } catch (err) {
    return handleFinanceError(err, requestId);
  }
}
