import { getClientIp, requireAuth } from '@/lib/auth/session';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import {
  assertCanReadSettings,
  assertCanUpdateSettings,
} from '@/modules/settings/settings.permissions';
import { updateInstituteSettingsSchema } from '@/modules/settings/settings.schemas';
import {
  getInstituteSettingsService,
  SettingsServiceError,
  updateInstituteSettingsService,
} from '@/modules/settings/settings.service';

export async function GET(request) {
  const requestId = createRequestId(request);

  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) {
    return auth.response;
  }

  const forbidden = assertCanReadSettings(auth.session, requestId);
  if (forbidden) {
    return forbidden;
  }

  try {
    const result = await getInstituteSettingsService(auth.identityDb, auth.workerEnv);
    return jsonOk(result, { requestId });
  } catch (err) {
    if (err instanceof SettingsServiceError) {
      return jsonError(err.code, err.message, { status: err.status, requestId });
    }
    return jsonError('INTERNAL_ERROR', 'Unable to load institute settings.', {
      status: 500,
      requestId,
    });
  }
}

export async function PATCH(request) {
  const requestId = createRequestId(request);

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

  try {
    const result = await updateInstituteSettingsService(
      auth.identityDb,
      auth.workerEnv,
      auth.session,
      parsed.data,
      {
        clientIp: getClientIp(request),
        requestId,
      }
    );
    return jsonOk(result, { requestId });
  } catch (err) {
    if (err instanceof SettingsServiceError) {
      return jsonError(err.code, err.message, { status: err.status, requestId });
    }
    return jsonError('INTERNAL_ERROR', 'Unable to update institute settings.', {
      status: 500,
      requestId,
    });
  }
}
