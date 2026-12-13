import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues, parseJsonBody } from '@/lib/validation/common';
import { assertCanManageStudents } from '@/modules/students/students.permissions';
import { createEnrollmentSchema, listEnrollmentsQuerySchema } from '@/modules/students/students.schemas';
import {
  createEnrollmentService,
  listEnrollmentsService,
  StudentsServiceError,
} from '@/modules/students/students.service';

export async function GET(request) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const permissionError = assertCanManageStudents(auth.session, requestId);
    if (permissionError) return permissionError;

    const url = new URL(request.url);
    const rawQuery = {
      page: url.searchParams.get('page') ?? undefined,
      pageSize: url.searchParams.get('pageSize') ?? undefined,
      studentId: url.searchParams.get('studentId') ?? undefined,
      academicSessionId: url.searchParams.get('academicSessionId') ?? undefined,
      classId: url.searchParams.get('classId') ?? undefined,
      enrollmentStatus: url.searchParams.get('enrollmentStatus') ?? undefined,
    };

    const parsed = listEnrollmentsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid enrollment list query parameters.', {
        status: 400,
        details: formatZodIssues(parsed.error),
        requestId,
      });
    }

    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const { enrollments, total } = await listEnrollmentsService(dbStudents, parsed.data);

    return jsonPaginated(
      enrollments,
      { page: parsed.data.page, pageSize: parsed.data.pageSize, total },
      { requestId }
    );
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof StudentsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('ENROLLMENT_LIST_FAILED', 'Unable to list enrollments.', {
      status: 500,
      requestId,
    });
  }
}

export async function POST(request) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanManageStudents(auth.session, requestId);
    if (permissionError) return permissionError;

    const parsed = await parseJsonBody(request, createEnrollmentSchema, requestId);
    if (!parsed.ok) return parsed.response;

    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const enrollment = await createEnrollmentService(
      dbStudents,
      auth.workerEnv,
      auth.session,
      parsed.data,
      { clientIp: getClientIp(request), requestId }
    );
    return jsonOk(enrollment, { status: 201, requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof StudentsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('ENROLLMENT_CREATE_FAILED', 'Unable to create enrollment.', {
      status: 500,
      requestId,
    });
  }
}