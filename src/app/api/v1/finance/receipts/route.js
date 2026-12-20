import { requireAuth } from '@/lib/auth/session';
import { createRequestId, jsonPaginated } from '@/lib/http/response';
import { toReceiptDto } from '@/modules/finance/finance.dto';
import { assertCanManageFinance } from '@/modules/finance/finance.permissions';
import { listReceiptsQuerySchema } from '@/modules/finance/finance.schemas';
import { listReceiptsService } from '@/modules/finance/finance.service';
import {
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
    const query = parseQueryParams(request, listReceiptsQuerySchema, requestId);
    if (!query.ok) return query.response;

    const dbRes = resolveFinanceDb(auth.workerEnv, requestId);
    if (!dbRes.ok) return dbRes.response;

    const result = await listReceiptsService(dbRes.db, query.data, auth.workerEnv);
    return jsonPaginated(
      result.receipts.map(toReceiptDto),
      { page: query.data.page, pageSize: query.data.pageSize, total: result.total },
      { requestId }
    );
  } catch (err) {
    return handleFinanceError(err, requestId);
  }
}
