import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import {
  assertCanManageStudents,
  assertCanReadStudent,
} from '@/modules/students/students.permissions';
import { studentIdSchema, updateStudentSchema } from '@/modules/students/students.schemas';
import {
  getStudentByIdService,
  StudentsServiceError,
  updateStudentLifecycleService,
  updateStudentService,
} from '@/modules/students/students.service';

export async function GET(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const params = await context?.params;
  const parsedId = studentIdSchema.safeParse(params?.id);
  if (!parsedId.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid student ID.', { status: 400, requestId });
  }

  const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
  const permissionError = await assertCanReadStudent(
    auth.session,
    parsedId.data,
    dbStudents,
    requestId
  );
  if (permissionError) return permissionError;

  try {
    const student = await getStudentByIdService(dbStudents, parsedId.data);
    if (student.updatedBy) {
      try {
        const dbIdentity = getDomainDb(auth.workerEnv, D1_BINDINGS.IDENTITY);
        const editor = await dbIdentity
          .prepare('SELECT phone_normalized FROM users WHERE id = ? LIMIT 1')
          .bind(student.updatedBy)
          .first();
        if (editor?.phone_normalized) {
          student.updatedByLabel = editor.phone_normalized;
        }
      } catch {
        /* editor label is best-effort */
      }
    }
    return jsonOk(student, { requestId });
  } catch (error) {
    if (error instanceof StudentsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('STUDENT_FETCH_FAILED', 'Unable to fetch student.', { status: 500, requestId });
  }
}

export async function PATCH(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
  if (csrfError) return csrfError;

  const permissionError = assertCanManageStudents(auth.session, requestId);
  if (permissionError) return permissionError;

  const params = await context?.params;
  const parsedId = studentIdSchema.safeParse(params?.id);
  if (!parsedId.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid student ID.', { status: 400, requestId });
  }

  const parsedBody = await parseJsonBody(request, updateStudentSchema, requestId);
  if (!parsedBody.ok) return parsedBody.response;

  try {
    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const updated = await updateStudentService(dbStudents, auth.session, parsedId.data, parsedBody.data, {
      clientIp: getClientIp(request),
      requestId,
      workerEnv: auth.workerEnv,
    });
    return jsonOk(updated, { requestId });
  } catch (error) {
    if (error instanceof StudentsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('STUDENT_UPDATE_FAILED', 'Unable to update student.', { status: 500, requestId });
  }
}

export async function DELETE(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
  if (csrfError) return csrfError;

  const forbidden = assertCanManageStudents(auth.session, requestId);
  if (forbidden) return forbidden;

  const params = await context?.params;
  const parsedId = studentIdSchema.safeParse(params?.id);
  if (!parsedId.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid student ID.', { status: 400, requestId });
  }

  const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
  try {
    const archived = await updateStudentLifecycleService(
      dbStudents,
      auth.session,
      parsedId.data,
      'LEFT'
    );
    return jsonOk({ id: archived.id, lifecycleStatus: archived.lifecycleStatus }, { requestId });
  } catch (error) {
    if (error instanceof StudentsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('STUDENT_DELETE_FAILED', 'Unable to delete student.', { status: 500, requestId });
  }
}
