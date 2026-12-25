import { getClientIp } from '@/lib/auth/session';
import { resolveWorkerEnv } from '@/lib/cloudflare/bindings';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import {
  createAdmissionQuerySchema,
  MAX_BODY_BYTES,
} from '@/modules/admission-queries/admission-queries.schemas';
import { submitAdmissionQueryService } from '@/modules/admission-queries/admission-queries.service';

/**
 * Submit a public Admission Enquiry (`POST /api/v1/public/admission-queries`).
 * Protected by Same-Origin CSRF checks, payload cap, honeypot sink,
 * WhatsApp OTP challenge verification, and atomic 1/hour per-mobile rate limits.
 *
 * @param {Request} request
 */
export const POST = withApiHandler(
  async (request, _context, { requestId }) => {
    const workerEnv = await resolveWorkerEnv();
    const csrfError = assertSameOrigin(request, { workerEnv, requestId });
    if (csrfError) return csrfError;

    const parsed = await parseJsonBody(request, createAdmissionQuerySchema, requestId, {
      maxBytes: MAX_BODY_BYTES,
    });
    if (!parsed.ok) return parsed.response;

    const clientIp = getClientIp(request, workerEnv);
    const receipt = await submitAdmissionQueryService({
      env: workerEnv,
      payload: parsed.data,
      clientIp,
      requestId,
    });

    return jsonOk(receipt, { status: 201, requestId });
  },
  {
    fallbackCode: 'ADMISSION_QUERY_SUBMIT_FAILED',
    fallbackMessage: 'Unable to submit admission enquiry right now. Please try again later.',
    fallbackStatus: 500,
  }
);
