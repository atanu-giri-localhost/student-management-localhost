import {
  buildSessionCookieHeader,
  getClientIp,
  getSessionCookieName,
  shouldUseSecureCookie,
} from '@/lib/auth/session';
import { resolveWorkerEnv } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { studentLoginSchema } from '@/modules/auth/auth.schemas';
import { AuthServiceError, studentPasswordLoginService } from '@/modules/auth/auth.service';

/**
 * Authenticate a student via Class + Roll Number + Password (`POST /api/v1/auth/student/login`).
 *
 * @param {Request} request
 */
export async function POST(request) {
  const requestId = createRequestId(request);

  try {
    const workerEnv = await resolveWorkerEnv();
    const csrfError = assertSameOrigin(request, { workerEnv, requestId });
    if (csrfError) return csrfError;

    const parsed = await parseJsonBody(request, studentLoginSchema, requestId);
    if (!parsed.ok) return parsed.response;

    const clientIp = getClientIp(request, workerEnv);
    const userAgent = request.headers.get('user-agent')?.slice(0, 255) ?? null;

    const { rawSessionToken, session } = await studentPasswordLoginService(workerEnv, {
      classId: parsed.data.classId,
      rollNumber: parsed.data.rollNumber,
      password: parsed.data.password,
      setupCode: parsed.data.setupCode,
      requestId,
      userAgent,
      clientIp,
    });

    const cookieHeader = buildSessionCookieHeader(rawSessionToken, {
      cookieName: getSessionCookieName(workerEnv),
      secure: shouldUseSecureCookie(workerEnv),
    });

    return jsonOk(
      {
        user: {
          id: session.userId,
          phoneNormalized: session.phoneNormalized,
          email: session.email,
          isActive: session.isActive,
          mustChangePassword: Boolean(session.mustChangePassword),
        },
        activeRole: session.activeRole,
        assignedRoles: session.assignedRoles,
        roles: session.roles,
        profiles: session.profiles,
        session: {
          id: session.sessionId,
          expiresAt: session.expiresAt,
        },
      },
      {
        requestId,
        headers: {
          'Set-Cookie': cookieHeader,
          'Cache-Control': 'private, no-store',
        },
      }
    );
  } catch (error) {
    if (error instanceof AuthServiceError) {
      return jsonError(error.code, error.message, {
        status: error.status,
        requestId,
      });
    }

    return jsonError('AUTH_LOGIN_FAILED', 'Unable to sign in.', {
      status: 503,
      requestId,
    });
  }
}
