import { requireAuth } from '@/lib/auth/session';
import { WorkerBindingError } from '@/lib/cloudflare/bindings';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { toDashboardReportDto } from '@/modules/reports/reports.dto';
import { assertCanViewReports } from '@/modules/reports/reports.permissions';
import { dashboardReportService } from '@/modules/reports/reports.service';

export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const denied = assertCanViewReports(auth.session, requestId);
  if (denied) return denied;

  try {
    const report = await dashboardReportService(auth.workerEnv);
    return jsonOk(toDashboardReportDto(report), { requestId });
  } catch (error) {
    console.error('Dashboard report failed', {
      requestId,
      name: error instanceof Error ? error.name : 'UnknownError',
      message: error instanceof Error ? error.message : String(error),
    });
    if (error instanceof WorkerBindingError) {
      return jsonError('DASHBOARD_REPORT_FAILED', 'Unable to load dashboard totals.', {
        status: 503,
        requestId,
      });
    }
    return jsonError('DASHBOARD_REPORT_FAILED', 'Unable to load dashboard totals.', {
      status: 503,
      requestId,
    });
  }
}
