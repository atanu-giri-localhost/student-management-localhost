import { getClientIp } from '@/lib/auth/session';
import { resolveWorkerEnv } from '@/lib/cloudflare/bindings';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import {
  MAX_OTP_REQUEST_BODY_BYTES,
  requestAdmissionQueryOtpSchema,
} from '@/modules/admission-queries/admission-queries.schemas';
import { requestAdmissionQueryOtpService } from '@/modules/admission-queries/admission-queries.service';

/**
 * Request a WhatsApp verification OTP for a public Admission Enquiry
 * (`POST /api/v1/public/admission-queries/otp/request`).
 * Protected by Same-Origin CSRF checks, payload cap, honeypot sink,
 * and atomic per-IP + per-phone sliding-window rate limits.
 *
 * @param {Request} request
 */
export const POST = withApiHandler(
  async (request, _context, { requestId }) => {
    const workerEnv = await resolveWorkerEnv();
    const csrfError = assertSameOrigin(request, { workerEnv, requestId });
    if (csrfError) return csrfError;

    const parsed = await parseJsonBody(request, requestAdmissionQueryOtpSchema, requestId, {
      maxBytes: MAX_OTP_REQUEST_BODY_BYTES,
    });
    if (!parsed.ok) return parsed.response;

    const clientIp = getClientIp(request, workerEnv);
    const result = await requestAdmissionQueryOtpService({
      env: workerEnv,
      payload: parsed.data,
      clientIp,
      requestId,
    });

    return jsonOk(result, { status: 200, requestId });
  },
  {
    fallbackCode: 'ADMISSION_QUERY_OTP_REQUEST_FAILED',
    fallbackMessage: 'Unable to send verification OTP right now. Please try again later.',
    fallbackStatus: 500,
  }
);
