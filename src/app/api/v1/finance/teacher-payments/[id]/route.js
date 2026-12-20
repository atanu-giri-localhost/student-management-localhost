import { requireAuth } from '@/lib/auth/session';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { toTeacherPaymentDto } from '@/modules/finance/finance.dto';
import {
  assertCanReadTeacherPayments,
  getEffectiveFinanceRoles,
} from '@/modules/finance/finance.permissions';
import { financeIdSchema } from '@/modules/finance/finance.schemas';
import {
  FinanceServiceError,
  getTeacherPaymentByIdService,
} from '@/modules/finance/finance.service';
import {
  handleFinanceError,
  parsePathParam,
  resolveFinanceDb,
} from '../../_lib';

export async function GET(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const basePermissionError = assertCanReadTeacherPayments(auth.session, undefined, requestId);
  if (basePermissionError) return basePermissionError;

  try {
    const idParam = await parsePathParam(context?.params, 'id', financeIdSchema, requestId);
    if (!idParam.ok) return idParam.response;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    const roles = getEffectiveFinanceRoles(auth.session);
    const isAdmin = roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');

    if (!isAdmin) {
      let item;
      try {
        item = await getTeacherPaymentByIdService(dbRes.db, auth.workerEnv, idParam.value);
      } catch (err) {
        if (err instanceof FinanceServiceError && err.status === 404) {
          return jsonError(
            'FORBIDDEN',
            'You do not have permission to access teacher payment records.',
            { status: 403, requestId }
          );
        }
        throw err;
      }
      const forbidden = assertCanReadTeacherPayments(
        auth.session,
        item.teacherProfileId,
        requestId
      );
      if (forbidden) return forbidden;
      return jsonOk(toTeacherPaymentDto(item, auth.session), { requestId });
    }

    const item = await getTeacherPaymentByIdService(dbRes.db, auth.workerEnv, idParam.value);
    return jsonOk(toTeacherPaymentDto(item, auth.session), { requestId });
  } catch (err) {
    return handleFinanceError(err, requestId);
  }
}
