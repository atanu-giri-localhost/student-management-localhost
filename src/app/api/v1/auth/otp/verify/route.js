import {
  buildSessionCookieHeader,
  getClientIp,
  getSessionCookieName,
  shouldUseSecureCookie,
} from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, resolveWorkerEnv } from '@/lib/cloudflare/bindings';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { otpVerifySchema } from '@/modules/auth/auth.schemas';
import { verifyOtpService } from '@/modules/auth/auth.service';

/**
 * Verify a 6-digit WhatsApp OTP and set an HttpOnly session cookie (`POST /api/v1/auth/otp/verify`).
 *
 * @param {Request} request
 */
export const POST = withApiHandler(
  async (request, _context, { requestId }) => {
    const workerEnv = await resolveWorkerEnv();
    const csrfError = assertSameOrigin(request, { workerEnv, requestId });
    if (csrfError) return csrfError;

    const parsed = await parseJsonBody(request, otpVerifySchema, requestId);
    if (!parsed.ok) return parsed.response;

    const identityDb = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
    const clientIp = getClientIp(request, workerEnv);
    const userAgent = request.headers.get('user-agent')?.slice(0, 255) ?? null;

    const { rawSessionToken, session } = await verifyOtpService(identityDb, workerEnv, {
      phoneNormalized: parsed.data.phone,
      otp: parsed.data.otp,
      portal: parsed.data.portal ?? null,
      userAgent,
      clientIp,
      requestId,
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
        },
      }
    );
  },
  {
    fallbackCode: 'AUTH_VERIFY_FAILED',
    fallbackMessage: 'Unable to verify OTP.',
    fallbackStatus: 503,
  }
);
