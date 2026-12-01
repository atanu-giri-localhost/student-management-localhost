import { requireAuth } from '@/lib/auth/session';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { assertCanViewReports } from '@/modules/reports/reports.permissions';
import { dashboardReportService } from '@/modules/reports/reports.service';

export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const denied = assertCanViewReports(auth.session, requestId);
  if (denied) return denied;

  try {
    return jsonOk(await dashboardReportService(auth.workerEnv), { requestId });
  } catch {
    return jsonError('DASHBOARD_REPORT_FAILED', 'Unable to load dashboard totals.', { status: 503, requestId });
  }
}
