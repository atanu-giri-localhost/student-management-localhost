import { getClientIp, requireAuth } from '@/lib/auth/session';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody, uuidSchema } from '@/lib/validation/common';
import { toTeacherPaymentDto } from '@/modules/finance/finance.dto';
import { assertCanReversePayment } from '@/modules/finance/finance.permissions';
import { reverseTeacherPaymentSchema } from '@/modules/finance/finance.schemas';
import { reverseTeacherPaymentService } from '@/modules/finance/finance.service';
import { handleFinanceError, resolveFinanceDb } from '../../../_lib';

export async function POST(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
  if (csrfError) return csrfError;

  const permissionError = assertCanReversePayment(auth.session, requestId);
  if (permissionError) return permissionError;

  try {
    const params = await context?.params;
    const parsedId = uuidSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid teacher payment ID.', {
        status: 400,
        requestId,
      });
    }

    const parsedBody = await parseJsonBody(request, reverseTeacherPaymentSchema, requestId);
    if (!parsedBody.ok) return parsedBody.response;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    const reversed = await reverseTeacherPaymentService(
      dbRes.db,
      auth.workerEnv,
      auth.session,
      parsedId.data,
      parsedBody.data,
      { clientIp: getClientIp(request), requestId }
    );
    return jsonOk(toTeacherPaymentDto(reversed, auth.session), { requestId });
  } catch (err) {
    return handleFinanceError(err, requestId);
  }
}
