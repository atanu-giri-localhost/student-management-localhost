import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { assertCanMarkPeriodAttendance } from '@/modules/attendance/attendance.permissions';
import {
  markPeriodAttendanceRecordsSchema,
  registerIdSchema,
} from '@/modules/attendance/attendance.schemas';
import {
  AttendanceServiceError,
  getPeriodRegisterScopeService,
  markPeriodAttendanceRecordsService,
} from '@/modules/attendance/attendance.service';

export async function PUT(request, context) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const params = await context?.params;
    const parsedId = registerIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid period attendance register ID.', {
        status: 400,
        requestId,
      });
    }

    const parsedBody = await parseJsonBody(request, markPeriodAttendanceRecordsSchema, requestId);
    if (!parsedBody.ok) return parsedBody.response;

    const dbAttendance = getDomainDb(auth.workerEnv, D1_BINDINGS.ATTENDANCE);
    const register = await getPeriodRegisterScopeService(dbAttendance, parsedId.data);

    const dbAcademics = auth.workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null;
    const permissionError = await assertCanMarkPeriodAttendance(
      dbAcademics,
      auth.session,
      {
        academicSessionId: register.academicSessionId,
        classId: register.classId,
        subjectId: register.subjectId,
      },
      requestId
    );
    if (permissionError) return permissionError;

    const updated = await markPeriodAttendanceRecordsService(
      dbAttendance,
      auth.workerEnv,
      auth.session,
      parsedId.data,
      parsedBody.data,
      {
        clientIp: getClientIp(request),
        requestId,
      },
      register
    );
    return jsonOk(updated, { requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof AttendanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('PERIOD_ATTENDANCE_MARK_FAILED', 'Unable to mark period attendance records.', {
      status: 500,
      requestId,
    });
  }
}
