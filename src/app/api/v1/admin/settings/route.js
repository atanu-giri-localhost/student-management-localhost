import { getClientIp, requireAuth } from '@/lib/auth/session';
import { withApiHandler } from '@/lib/http/api-handler';
import { assertSameOrigin } from '@/lib/http/csrf';
import { jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import {
  assertCanReadSettings,
  assertCanUpdateSettings,
} from '@/modules/settings/settings.permissions';
import { updateInstituteSettingsSchema } from '@/modules/settings/settings.schemas';
import {
  getInstituteSettingsService,
  updateInstituteSettingsService,
} from '@/modules/settings/settings.service';

export const GET = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) {
      return auth.response;
    }

    const forbidden = assertCanReadSettings(auth.session, requestId);
    if (forbidden) {
      return forbidden;
    }

    const result = await getInstituteSettingsService(auth.identityDb, auth.workerEnv);
    return jsonOk(result, { requestId });
  },
  {
    fallbackCode: 'INTERNAL_ERROR',
    fallbackMessage: 'Unable to load institute settings.',
    fallbackStatus: 500,
  }
);

export const PATCH = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) {
      return auth.response;
    }

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) {
      return csrfError;
    }

    const forbidden = assertCanUpdateSettings(auth.session, requestId);
    if (forbidden) {
      return forbidden;
    }

    const parsed = await parseJsonBody(request, updateInstituteSettingsSchema, requestId);
    if (!parsed.ok) {
      return parsed.response;
    }

    const result = await updateInstituteSettingsService(
      auth.identityDb,
      auth.workerEnv,
      auth.session,
      parsed.data,
      {
        clientIp: getClientIp(request, auth.workerEnv),
        requestId,
      }
    );
    return jsonOk(result, { requestId });
  },
  {
    fallbackCode: 'INTERNAL_ERROR',
    fallbackMessage: 'Unable to update institute settings.',
    fallbackStatus: 500,
  }
);
