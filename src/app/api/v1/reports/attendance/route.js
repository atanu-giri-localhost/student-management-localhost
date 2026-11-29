import { requireAuth } from '@/lib/auth/session';
import { assertCanViewReports } from '@/modules/reports/reports.permissions';
import { reportAttendanceQuerySchema } from '@/modules/reports/reports.schemas';
import {
  ATTENDANCE_REPORT_COLUMNS,
  attendanceReportService,
} from '@/modules/reports/reports.service';
import { createRequestId, runReport } from '../_lib';

export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const denied = assertCanViewReports(auth.session, requestId);
  if (denied) return denied;

  return runReport({
    request,
    schema: reportAttendanceQuerySchema,
    service: attendanceReportService,
    workerEnv: auth.workerEnv,
    filename: 'attendance-summary',
    requestId,
    columns: ATTENDANCE_REPORT_COLUMNS,
  });
}