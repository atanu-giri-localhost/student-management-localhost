import { requireAuth } from '@/lib/auth/session';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonOk } from '@/lib/http/response';
import { toReceiptDto } from '@/modules/finance/finance.dto';
import { assertCanManageFinance } from '@/modules/finance/finance.permissions';
import { financeIdSchema } from '@/modules/finance/finance.schemas';
import {
  isIdempotentReplay,
  issueReceiptForPaymentService,
} from '@/modules/finance/finance.service';
import {
  buildAuditMeta,
  handleFinanceError,
  parsePathParam,
  resolveFinanceDb,
} from '../../../_lib';

export async function POST(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
  if (csrfError) return csrfError;

  const forbidden = assertCanManageFinance(auth.session, requestId);
  if (forbidden) return forbidden;

  try {
    const idParam = await parsePathParam(context?.params, 'id', financeIdSchema, requestId);
    if (!idParam.ok) return idParam.response;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    const receipt = await issueReceiptForPaymentService(
      dbRes.db,
      auth.workerEnv,
      auth.session,
      idParam.value,
      buildAuditMeta(request, requestId)
    );
    return jsonOk(toReceiptDto(receipt), {
      status: isIdempotentReplay(receipt) ? 200 : 201,
      requestId,
    });
  } catch (err) {
    return handleFinanceError(err, requestId);
  }
}
