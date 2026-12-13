import { getClientIp, requireAuth, requireRole } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { toPerformanceRecordDto } from '@/modules/performance/performance.dto';
import {
  assertCanAccessClassPerformance,
  assertCanAccessClassSubjectPerformance,
} from '@/modules/performance/performance.permissions';
import { bulkCreatePerformanceRecordsSchema } from '@/modules/performance/performance.schemas';
import {
  bulkCreatePerformanceRecordsService,
  PerformanceServiceError,
} from '@/modules/performance/performance.service';

export async function POST(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
  if (csrfError) return csrfError;

  const roleError = requireRole(
    auth.session,
    ['SUPER_ADMIN', 'COACHING_ADMIN', 'TEACHER'],
    requestId
  );
  if (roleError) return roleError;

  const parsed = await parseJsonBody(request, bulkCreatePerformanceRecordsSchema, requestId);
  if (!parsed.ok) return parsed.response;

  try {
    const dbAcademics = getDomainDb(auth.workerEnv, D1_BINDINGS.ACADEMICS);
    let academicSessionId = parsed.data.academicSessionId ?? null;
    if (!academicSessionId) {
      const activeSess = await dbAcademics
        .prepare('SELECT id FROM academic_sessions WHERE is_active = 1 LIMIT 1')
        .first();
      academicSessionId = activeSess?.id ?? null;
    }

    if (!academicSessionId) {
      return jsonError('NOT_FOUND', 'No active academic session found.', {
        status: 404,
        requestId,
      });
    }

    const scopeError = parsed.data.subjectId
      ? await assertCanAccessClassSubjectPerformance(
          dbAcademics,
          auth.session,
          {
            academicSessionId,
            classId: parsed.data.classId,
            subjectId: parsed.data.subjectId,
          },
          requestId
        )
      : await assertCanAccessClassPerformance(
          dbAcademics,
          auth.session,
          {
            academicSessionId,
            classId: parsed.data.classId,
          },
          requestId
        );

    if (scopeError) return scopeError;

    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const result = await bulkCreatePerformanceRecordsService(
      dbPerformance,
      auth.workerEnv,
      auth.session,
      {
        ...parsed.data,
        academicSessionId,
      },
      {
        clientIp: getClientIp(request),
        requestId,
      }
    );

    return jsonOk(
      {
        ...result,
        records: result.records.map((rec) => toPerformanceRecordDto(rec, auth.session)),
      },
      { status: 201, requestId }
    );
  } catch (error) {
    if (error instanceof PerformanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError(
      'PERFORMANCE_BULK_CREATE_FAILED',
      'Unable to save daily remarks.',
      { status: 500, requestId }
    );
  }
}
