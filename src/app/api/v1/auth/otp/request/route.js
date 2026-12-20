import { getClientIp } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, resolveWorkerEnv } from '@/lib/cloudflare/bindings';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { otpRequestSchema } from '@/modules/auth/auth.schemas';
import { requestOtpService } from '@/modules/auth/auth.service';

/**
 * Request a WhatsApp OTP challenge (`POST /api/v1/auth/otp/request`).
 * Returns an identical 200 anti-enumeration response regardless of account existence.
 *
 * @param {Request} request
 */
export const POST = withApiHandler(
  async (request, _context, { requestId }) => {
    const workerEnv = await resolveWorkerEnv();
    const csrfError = assertSameOrigin(request, { workerEnv, requestId });
    if (csrfError) return csrfError;

    const parsed = await parseJsonBody(request, otpRequestSchema, requestId);
    if (!parsed.ok) return parsed.response;

    const identityDb = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
    const clientIp = getClientIp(request, workerEnv);

    const data = await requestOtpService(identityDb, workerEnv, {
      phoneNormalized: parsed.data.phone,
      portal: parsed.data.portal ?? null,
      clientIp,
      requestId,
    });

    return jsonOk(data, { requestId });
  },
  {
    fallbackCode: 'AUTH_REQUEST_FAILED',
    fallbackMessage: 'Unable to process OTP request.',
    fallbackStatus: 503,
  }
);
