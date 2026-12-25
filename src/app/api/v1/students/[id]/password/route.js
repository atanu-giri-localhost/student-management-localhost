import { getClientIp, requireAuth } from '@/lib/auth/session';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { formatZodIssues, parseJsonBody, uuidSchema } from '@/lib/validation/common';
import { resetStudentPasswordSchema } from '@/modules/auth/auth.schemas';
import { AuthServiceError, setStudentPasswordService } from '@/modules/auth/auth.service';
import { assertCanManageStudents } from '@/modules/students/students.permissions';

/**
 * Admin-only student password set/reset (`POST /api/v1/students/[id]/password`).
 */
export async function POST(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
  if (csrfError) return csrfError;

  const forbidden = assertCanManageStudents(auth.session, requestId);
  if (forbidden) return forbidden;

  const params = await context?.params;
  const idParsed = uuidSchema.safeParse(params?.id);
  if (!idParsed.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid student ID.', {
      status: 400,
      details: formatZodIssues(idParsed.error),
      requestId,
    });
  }

  const body = await parseJsonBody(request, resetStudentPasswordSchema, requestId);
  if (!body.ok) return body.response;

  try {
    const result = await setStudentPasswordService(
      auth.workerEnv,
      auth.session,
      idParsed.data,
      body.data,
      { clientIp: getClientIp(request, auth.workerEnv), requestId }
    );
    return jsonOk(result, {
      requestId,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    if (error instanceof AuthServiceError) {
      return jsonError(error.code, error.message, {
        status: error.status,
        requestId,
        headers: { 'Cache-Control': 'private, no-store' },
      });
    }
    return jsonError('PASSWORD_UPDATE_FAILED', 'Unable to update student password.', {
      status: 500,
      requestId,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
}