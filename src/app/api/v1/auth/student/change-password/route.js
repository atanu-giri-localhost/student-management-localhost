import { getClientIp, requireAuth, requireRole } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { changeStudentPasswordSchema } from '@/modules/auth/auth.schemas';
import { AuthServiceError, changeStudentPasswordService } from '@/modules/auth/auth.service';

export async function POST(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId, allowPasswordChangePending: true });
  if (!auth.ok) return auth.response;

  const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
  if (csrfError) return csrfError;

  const roleError = requireRole(auth.session, ['STUDENT'], requestId);
  if (roleError) return roleError;

  const parsed = await parseJsonBody(request, changeStudentPasswordSchema, requestId);
  if (!parsed.ok) return parsed.response;

  try {
    const dbIdentity = getDomainDb(auth.workerEnv, D1_BINDINGS.IDENTITY);
    const result = await changeStudentPasswordService(dbIdentity, auth.session, parsed.data, {
      clientIp: getClientIp(request, auth.workerEnv),
      requestId,
      sessionId: auth.session.sessionId,
      workerEnv: auth.workerEnv,
    });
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
    return jsonError('PASSWORD_CHANGE_FAILED', 'Unable to change password.', {
      status: 500,
      requestId,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
}
