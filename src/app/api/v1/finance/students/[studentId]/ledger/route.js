import { requireAuth } from '@/lib/auth/session';
import { createRequestId, jsonOk } from '@/lib/http/response';
import {
  toAdjustmentDto,
  toInvoiceDto,
  toPaymentDto,
  toStudentBalanceDto,
} from '@/modules/finance/finance.dto';
import { assertCanReadStudentFinance } from '@/modules/finance/finance.permissions';
import {
  financeIdSchema,
  studentLedgerQuerySchema,
} from '@/modules/finance/finance.schemas';
import { getStudentFeeLedgerService } from '@/modules/finance/finance.service';
import {
  assertCanAccessStudentFinanceEndpoint,
  handleFinanceError,
  parsePathParam,
  parseQueryParams,
  resolveFinanceDb,
  resolveStudentsDb,
} from '../../../_lib';

export async function GET(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const feeWall = assertCanAccessStudentFinanceEndpoint(auth.session, requestId);
  if (feeWall) return feeWall;

  try {
    const studentIdParam = await parsePathParam(
      context?.params,
      'studentId',
      financeIdSchema,
      requestId
    );
    if (!studentIdParam.ok) return studentIdParam.response;

    const query = parseQueryParams(request, studentLedgerQuerySchema, requestId);
    if (!query.ok) return query.response;

    const studentsDbRes = resolveStudentsDb(auth.workerEnv, requestId);
    if (!studentsDbRes.ok) return studentsDbRes.response;

    const forbidden = await assertCanReadStudentFinance(
      studentsDbRes.db,
      auth.session,
      studentIdParam.value,
      requestId
    );
    if (forbidden) return forbidden;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    const ledger = await getStudentFeeLedgerService(
      dbRes.db,
      auth.workerEnv,
      studentIdParam.value,
      { academicSessionId: query.data.academicSessionId }
    );
    return jsonOk(
      {
        balance: toStudentBalanceDto(ledger.balance),
        invoices: ledger.invoices.map(toInvoiceDto),
        payments: ledger.payments.map((p) => toPaymentDto(p, auth.session)),
        adjustments: ledger.adjustments.map((a) => toAdjustmentDto(a, auth.session)),
      },
      { requestId }
    );
  } catch (err) {
    return handleFinanceError(err, requestId);
  }
}
