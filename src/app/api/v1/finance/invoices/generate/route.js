import { requireAuth } from '@/lib/auth/session';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { toInvoiceDto } from '@/modules/finance/finance.dto';
import { assertCanManageFinance } from '@/modules/finance/finance.permissions';
import { generateBulkInvoicesSchema } from '@/modules/finance/finance.schemas';
import { generateBulkInvoicesService } from '@/modules/finance/finance.service';
import {
  buildAuditMeta,
  handleFinanceError,
  resolveFinanceDb,
} from '../../_lib';

export async function POST(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
  if (csrfError) return csrfError;

  const forbidden = assertCanManageFinance(auth.session, requestId);
  if (forbidden) return forbidden;

  try {
    const body = await parseJsonBody(request, generateBulkInvoicesSchema, requestId);
    if (!body.ok) return body.response;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    const result = await generateBulkInvoicesService(
      dbRes.db,
      auth.workerEnv,
      auth.session,
      body.data,
      buildAuditMeta(request, requestId)
    );
    return jsonOk(
      {
        generatedCount: result.generatedCount,
        skippedCount: result.skippedCount,
        unmatchedStudentIds: result.unmatchedStudentIds,
        skipped: result.skipped,
        invoices: result.invoices.map(toInvoiceDto),
      },
      { status: result.generatedCount > 0 ? 201 : 200, requestId }
    );
  } catch (err) {
    return handleFinanceError(err, requestId);
  }
}
