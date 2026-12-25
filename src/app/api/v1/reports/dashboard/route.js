import { requireAuth } from '@/lib/auth/session';
import { withApiHandler } from '@/lib/http/api-handler';
import { jsonOk } from '@/lib/http/response';
import { toDashboardReportDto } from '@/modules/reports/reports.dto';
import { assertCanViewReports } from '@/modules/reports/reports.permissions';
import { dashboardReportService } from '@/modules/reports/reports.service';

export const GET = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const denied = assertCanViewReports(auth.session, requestId);
    if (denied) return denied;

    const report = await dashboardReportService(auth.workerEnv);
    return jsonOk(toDashboardReportDto(report), { requestId });
  },
  {
    fallbackCode: 'DASHBOARD_REPORT_FAILED',
    fallbackMessage: 'Unable to load dashboard totals.',
    fallbackStatus: 503,
  }
);
