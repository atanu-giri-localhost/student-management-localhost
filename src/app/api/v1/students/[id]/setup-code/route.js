import { getClientIp, requireAuth } from '@/lib/auth/session';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { formatZodIssues, parseJsonBody, uuidSchema } from '@/lib/validation/common';
import { issueStudentSetupSchema } from '@/modules/auth/auth.schemas';
import { AuthServiceError, issueStudentSetupService } from '@/modules/auth/auth.service';
import { assertCanManageStudents } from '@/modules/students/students.permissions';

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' };

/**
 * Build safe no-store headers and forward `Retry-After` on 429 rate-limit errors.
 *
 * @param {AuthServiceError} error
 * @returns {Record<string, string>}
 */
function buildAuthErrorHeaders(error) {
  const headers = { ...NO_STORE_HEADERS };
  if (error.status === 429) {
    const retryAfter =
      error.extra?.retryAfterSeconds ??
      error.details?.retryAfterSeconds ??
      error.retryAfterSeconds;
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      headers['Retry-After'] = String(Math.ceil(seconds));
    }
  }
  return headers;
}

/**
 * Admin-only one-time student recovery/setup code issuance (`POST /api/v1/students/[id]/setup-code`).
 *
 * @param {Request} request
 * @param {{ params?: Promise<{ id?: string }> | { id?: string } }} context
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
      headers: NO_STORE_HEADERS,
    });
  }

  const body = await parseJsonBody(request, issueStudentSetupSchema, requestId);
  if (!body.ok) return body.response;

  try {
    const result = await issueStudentSetupService(auth.workerEnv, auth.session, idParsed.data, {
      clientIp: getClientIp(request, auth.workerEnv),
      requestId,
    });
    return jsonOk(result, {
      requestId,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    if (error instanceof AuthServiceError) {
      return jsonError(error.code, error.message, {
        status: error.status,
        requestId,
        headers: buildAuthErrorHeaders(error),
      });
    }
    return jsonError('SETUP_CODE_ISSUE_FAILED', 'Unable to issue student recovery code.', {
      status: 500,
      requestId,
      headers: NO_STORE_HEADERS,
    });
  }
}
