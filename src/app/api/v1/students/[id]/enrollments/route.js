import { requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { createRequestId, jsonError, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues } from '@/lib/validation/common';
import { assertCanReadStudent } from '@/modules/students/students.permissions';
import { listEnrollmentsQuerySchema, studentIdSchema } from '@/modules/students/students.schemas';
import { listEnrollmentsService, StudentsServiceError } from '@/modules/students/students.service';

export async function GET(request, context) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const params = await context?.params;
    const parsedId = studentIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid student ID.', { status: 400, requestId });
    }

    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const permissionError = await assertCanReadStudent(auth.session, parsedId.data, dbStudents, requestId);
    if (permissionError) return permissionError;

    const url = new URL(request.url);
    const rawQuery = {
      page: url.searchParams.get('page') ?? undefined,
      pageSize: url.searchParams.get('pageSize') ?? undefined,
      academicSessionId: url.searchParams.get('academicSessionId') ?? undefined,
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

    const { enrollments, total } = await listEnrollmentsService(dbStudents, {
      ...parsed.data,
      studentId: parsedId.data,
    });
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