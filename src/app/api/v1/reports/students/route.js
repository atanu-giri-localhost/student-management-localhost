import { requireAuth } from '@/lib/auth/session';
import { assertCanViewReports } from '@/modules/reports/reports.permissions';
import { reportStudentsQuerySchema } from '@/modules/reports/reports.schemas';
import { studentsReportService } from '@/modules/reports/reports.service';
import { createRequestId, runReport } from '../_lib';

export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const denied = assertCanViewReports(auth.session, requestId);
  if (denied) return denied;

  return runReport({
    request,
    schema: reportStudentsQuerySchema,
    service: studentsReportService,
    workerEnv: auth.workerEnv,
    filename: 'students',
    requestId,
  });
}