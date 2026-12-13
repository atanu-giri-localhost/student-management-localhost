import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import {
  assertCanManageAttendance,
  assertCanMarkPeriodAttendance,
} from '@/modules/attendance/attendance.permissions';
import { registerIdSchema, updateRegisterLockSchema } from '@/modules/attendance/attendance.schemas';
import {
  AttendanceServiceError,
  getPeriodRegisterByIdService,
  updatePeriodRegisterLockService,
} from '@/modules/attendance/attendance.service';

export async function GET(request, context) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const params = await context?.params;
    const parsedId = registerIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid period attendance register ID.', {
        status: 400,
        requestId,
      });
    }

    const dbAttendance = getDomainDb(auth.workerEnv, D1_BINDINGS.ATTENDANCE);
    const register = await getPeriodRegisterByIdService(dbAttendance, parsedId.data);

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

    return jsonOk(register, { requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof AttendanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('PERIOD_REGISTER_FETCH_FAILED', 'Unable to fetch period attendance register.', {
      status: 500,
      requestId,
    });
  }
}

export async function PATCH(request, context) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageAttendance(auth.session, requestId);
    if (permissionError) return permissionError;

    const params = await context?.params;
    const parsedId = registerIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid period attendance register ID.', {
        status: 400,
        requestId,
      });
    }

    const parsedBody = await parseJsonBody(request, updateRegisterLockSchema, requestId);
    if (!parsedBody.ok) return parsedBody.response;

    const dbAttendance = getDomainDb(auth.workerEnv, D1_BINDINGS.ATTENDANCE);
    const updated = await updatePeriodRegisterLockService(
      dbAttendance,
      auth.session,
      parsedId.data,
      parsedBody.data,
      { clientIp: getClientIp(request), requestId }
    );
    return jsonOk(updated, { requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof AttendanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError(
      'PERIOD_REGISTER_LOCK_FAILED',
      'Unable to update period attendance register lock.',
      {
        status: 500,
        requestId,
      }
    );
  }
}
