import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues, parseJsonBody } from '@/lib/validation/common';
import { assertCanManageAttendance } from '@/modules/attendance/attendance.permissions';
import {
  listTeacherAttendanceQuerySchema,
  markTeacherAttendanceSchema,
} from '@/modules/attendance/attendance.schemas';
import {
  AttendanceServiceError,
  listTeacherAttendanceService,
  markTeacherAttendanceService,
} from '@/modules/attendance/attendance.service';

/**
 * List teacher attendance records (`GET /api/v1/attendance/teachers`).
 */
export async function GET(request) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const forbidden = assertCanManageAttendance(auth.session, requestId);
    if (forbidden) return forbidden;

    const url = new URL(request.url);
    const parsed = listTeacherAttendanceQuerySchema.safeParse({
      page: url.searchParams.get('page') ?? undefined,
      pageSize: url.searchParams.get('pageSize') ?? undefined,
      teacherProfileId: url.searchParams.get('teacherProfileId') ?? undefined,
      fromDate: url.searchParams.get('fromDate') ?? undefined,
      toDate: url.searchParams.get('toDate') ?? undefined,
    });
    if (!parsed.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid teacher attendance query parameters.', {
        status: 400,
        details: formatZodIssues(parsed.error),
        requestId,
      });
    }

    const dbAttendance = getDomainDb(auth.workerEnv, D1_BINDINGS.ATTENDANCE);
    const { records, total } = await listTeacherAttendanceService(dbAttendance, parsed.data);
    return jsonPaginated(
      records,
      { page: parsed.data.page, pageSize: parsed.data.pageSize, total },
      { requestId }
    );
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof AttendanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('TEACHER_ATTENDANCE_LIST_FAILED', 'Unable to load teacher attendance.', {
      status: 500,
      requestId,
    });
  }
}

/**
 * Mark or update teacher attendance for a date (`POST /api/v1/attendance/teachers`).
 */
export async function POST(request) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const forbidden = assertCanManageAttendance(auth.session, requestId);
    if (forbidden) return forbidden;

    const parsed = await parseJsonBody(request, markTeacherAttendanceSchema, requestId);
    if (!parsed.ok) return parsed.response;

    const dbAttendance = getDomainDb(auth.workerEnv, D1_BINDINGS.ATTENDANCE);
    const result = await markTeacherAttendanceService(
      dbAttendance,
      auth.workerEnv,
      auth.session,
      parsed.data,
      { clientIp: getClientIp(request), requestId }
    );
    return jsonOk(result, { status: 201, requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof AttendanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('TEACHER_ATTENDANCE_MARK_FAILED', 'Unable to save teacher attendance.', {
      status: 500,
      requestId,
    });
  }
}