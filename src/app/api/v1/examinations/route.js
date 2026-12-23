import { getClientIp, requireAuth, requireRole } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues, parseJsonBody } from '@/lib/validation/common';
import { toExaminationDto } from '@/modules/performance/performance.dto';
import {
  assertClassTeacherCanManageClass,
  getEffectiveRoles,
  resolveTeacherExamScope,
} from '@/modules/performance/performance.permissions';
import {
  createExaminationSchema,
  listExaminationsQuerySchema,
} from '@/modules/performance/performance.schemas';
import {
  createExaminationService,
  listExaminationsService,
  PerformanceServiceError,
} from '@/modules/performance/performance.service';

export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const sp = new URL(request.url).searchParams;
  const parsedQuery = listExaminationsQuerySchema.safeParse({
    page: sp.get('page') ?? undefined,
    pageSize: sp.get('pageSize') ?? undefined,
    academicSessionId: sp.get('academicSessionId') ?? undefined,
    classId: sp.get('classId') ?? undefined,
    examType: sp.get('examType') ?? undefined,
    isPublished: sp.get('isPublished') ?? undefined,
  });
  if (!parsedQuery.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid examination list query parameters.', {
      status: 400,
      details: formatZodIssues(parsedQuery.error),
      requestId,
    });
  }

  const roles = getEffectiveRoles(auth.session);
  const isAdmin = roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');
  const isTeacher = !isAdmin && roles.includes('TEACHER');

  let effectiveQuery = parsedQuery.data;

  if (!isAdmin) {
    if (isTeacher) {
      const dbAcademics = auth.workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null;
      const teacherScope = await resolveTeacherExamScope(dbAcademics, auth.session);
      if (!teacherScope.activeSessionId || teacherScope.assignedClassIds.length === 0) {
        return jsonPaginated(
          [],
          { page: effectiveQuery.page, pageSize: effectiveQuery.pageSize, total: 0 },
          { requestId }
        );
      }
      if (
        parsedQuery.data.classId &&
        !teacherScope.assignedClassIds.includes(parsedQuery.data.classId)
      ) {
        return jsonError(
          'FORBIDDEN',
          'You do not have an active assignment for this class.',
          { status: 403, requestId }
        );
      }
      effectiveQuery = { ...parsedQuery.data, teacherScope };
    } else {
      effectiveQuery = { ...parsedQuery.data, isPublished: true };
    }
  }

  try {
    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const { examinations, total } = await listExaminationsService(dbPerformance, effectiveQuery);
    return jsonPaginated(
      examinations.map((exam) => toExaminationDto(exam, auth.session)),
      { page: effectiveQuery.page, pageSize: effectiveQuery.pageSize, total },
      { requestId }
    );
  } catch (error) {
    if (error instanceof PerformanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('EXAMINATIONS_LIST_FAILED', 'Unable to list examinations.', {
      status: 500,
      requestId,
    });
  }
}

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

  const parsed = await parseJsonBody(request, createExaminationSchema, requestId);
  if (!parsed.ok) return parsed.response;

  const roles = getEffectiveRoles(auth.session);
  const isAdmin = roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');

  if (!isAdmin) {
    const dbAcademics = auth.workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null;
    const teacherScope = await resolveTeacherExamScope(dbAcademics, auth.session);
    if (teacherScope.classTeacherClassIds.length === 0) {
      return jsonError(
        'FORBIDDEN',
        'Only assigned class teachers or admins can create examinations.',
        { status: 403, requestId }
      );
    }
    if (!parsed.data.classId) {
      return jsonError(
        'VALIDATION_ERROR',
        'Class teachers must specify classId when creating an examination.',
        { status: 400, requestId }
      );
    }
    const permissionError = await assertClassTeacherCanManageClass(auth.session, {
      dbAcademics,
      academicSessionId: parsed.data.academicSessionId,
      classId: parsed.data.classId,
      requestId,
    });
    if (permissionError) return permissionError;
  }

  try {
    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const created = await createExaminationService(
      dbPerformance,
      auth.workerEnv,
      auth.session,
      parsed.data,
      {
        clientIp: getClientIp(request),
        requestId,
      }
    );
    return jsonOk(toExaminationDto(created, auth.session), { status: 201, requestId });
  } catch (error) {
    if (error instanceof PerformanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('EXAMINATION_CREATE_FAILED', 'Unable to create examination.', {
      status: 500,
      requestId,
    });
  }
}
