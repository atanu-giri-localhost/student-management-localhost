import { getClientIp, requireAuth, requireRole } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues } from '@/lib/validation/common';
import { toExamSubjectDto } from '@/modules/performance/performance.dto';
import {
  assertClassTeacherCanManageClass,
  getEffectiveRoles,
  resolveTeacherExamScope,
} from '@/modules/performance/performance.permissions';
import {
  createExamSubjectSchema,
  examinationIdSchema,
  listExamSubjectsQuerySchema,
} from '@/modules/performance/performance.schemas';
import {
  createExamSubjectService,
  getExaminationByIdService,
  hasExamSubjectsForClassesService,
  listExamSubjectsService,
  PerformanceServiceError,
} from '@/modules/performance/performance.service';

export async function GET(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const params = await context?.params;
  const parsedExamId = examinationIdSchema.safeParse(params?.id);
  if (!parsedExamId.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid examination ID.', {
      status: 400,
      requestId,
    });
  }

  const sp = new URL(request.url).searchParams;
  const parsedQuery = listExamSubjectsQuerySchema.safeParse({
    page: sp.get('page') ?? undefined,
    pageSize: sp.get('pageSize') ?? undefined,
    examinationId: parsedExamId.data,
    classId: sp.get('classId') ?? undefined,
    subjectId: sp.get('subjectId') ?? undefined,
  });
  if (!parsedQuery.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid exam subject list query parameters.', {
      status: 400,
      details: formatZodIssues(parsedQuery.error),
      requestId,
    });
  }

  try {
    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const exam = await getExaminationByIdService(dbPerformance, parsedExamId.data);

    const roles = getEffectiveRoles(auth.session);
    const isAdmin = roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');
    const isTeacher = !isAdmin && roles.includes('TEACHER');

    let effectiveQuery = parsedQuery.data;

    if (!isAdmin) {
      if (isTeacher) {
        const dbAcademics = auth.workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null;
        const teacherScope = await resolveTeacherExamScope(dbAcademics, auth.session);
        if (!teacherScope.activeSessionId || exam.academicSessionId !== teacherScope.activeSessionId) {
          return jsonError('FORBIDDEN', 'You do not have permission to view these exam subjects.', {
            status: 403,
            requestId,
          });
        }

        let allowedClassIds = null;
        if (exam.classId !== null && teacherScope.classTeacherClassIds.includes(exam.classId)) {
          allowedClassIds = [exam.classId];
        } else if (exam.classId === null && teacherScope.classTeacherClassIds.length > 0) {
          allowedClassIds = exam.isPublished
            ? teacherScope.assignedClassIds
            : teacherScope.classTeacherClassIds;
        } else if (exam.isPublished) {
          if (exam.classId !== null) {
            if (!teacherScope.assignedClassIds.includes(exam.classId)) {
              return jsonError(
                'FORBIDDEN',
                'You do not have permission to view these exam subjects.',
                { status: 403, requestId }
              );
            }
            allowedClassIds = [exam.classId];
          } else {
            const hasAssignedPaper = await hasExamSubjectsForClassesService(
              dbPerformance,
              exam.id,
              teacherScope.assignedClassIds
            );
            if (!hasAssignedPaper) {
              return jsonError(
                'FORBIDDEN',
                'You do not have permission to view these exam subjects.',
                { status: 403, requestId }
              );
            }
            allowedClassIds = teacherScope.assignedClassIds;
          }
        } else {
          return jsonError(
            'FORBIDDEN',
            'You do not have permission to view unpublished examinations.',
            { status: 403, requestId }
          );
        }

        if (parsedQuery.data.classId && !allowedClassIds.includes(parsedQuery.data.classId)) {
          return jsonError(
            'FORBIDDEN',
            'You do not have permission to view exam subjects for this class.',
            { status: 403, requestId }
          );
        }

        effectiveQuery = { ...parsedQuery.data, classIds: allowedClassIds };
      } else if (!exam.isPublished) {
        return jsonError('FORBIDDEN', 'You do not have permission to view unpublished examinations.', {
          status: 403,
          requestId,
        });
      }
    }

    const { examSubjects, total } = await listExamSubjectsService(dbPerformance, effectiveQuery);
    return jsonPaginated(
      examSubjects.map(toExamSubjectDto),
      { page: effectiveQuery.page, pageSize: effectiveQuery.pageSize, total },
      { requestId }
    );
  } catch (error) {
    if (error instanceof PerformanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('EXAM_SUBJECTS_LIST_FAILED', 'Unable to list exam subjects.', {
      status: 500,
      requestId,
    });
  }
}

export async function POST(request, context) {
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

  const params = await context?.params;
  const parsedExamId = examinationIdSchema.safeParse(params?.id);
  if (!parsedExamId.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid examination ID.', {
      status: 400,
      requestId,
    });
  }

  let rawBody;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError('INVALID_JSON', 'Request body must be valid JSON.', {
      status: 400,
      requestId,
    });
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return jsonError('VALIDATION_ERROR', 'Request body must be a JSON object.', {
      status: 400,
      requestId,
    });
  }

  if (rawBody.examinationId !== undefined && rawBody.examinationId !== parsedExamId.data) {
    return jsonError('VALIDATION_ERROR', 'Body examinationId must match route examination ID.', {
      status: 400,
      requestId,
    });
  }

  const parsed = createExamSubjectSchema.safeParse({
    ...rawBody,
    examinationId: parsedExamId.data,
  });
  if (!parsed.success) {
    return jsonError('VALIDATION_ERROR', 'Request validation failed.', {
      status: 400,
      details: formatZodIssues(parsed.error),
      requestId,
    });
  }

  try {
    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const roles = getEffectiveRoles(auth.session);
    const isAdmin = roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');

    if (!isAdmin) {
      const exam = await getExaminationByIdService(dbPerformance, parsedExamId.data);
      const dbAcademics = auth.workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null;
      const permissionError = await assertClassTeacherCanManageClass(auth.session, {
        dbAcademics,
        academicSessionId: exam.academicSessionId,
        classId: parsed.data.classId,
        requestId,
      });
      if (permissionError) return permissionError;
      if (exam.classId !== null && exam.classId !== parsed.data.classId) {
        return jsonError(
          'FORBIDDEN',
          'You cannot add exam papers for a different class on this class-owned examination.',
          { status: 403, requestId }
        );
      }
    }

    const created = await createExamSubjectService(
      dbPerformance,
      auth.workerEnv,
      auth.session,
      parsed.data,
      {
        clientIp: getClientIp(request),
        requestId,
      }
    );
    return jsonOk(toExamSubjectDto(created), { status: 201, requestId });
  } catch (error) {
    if (error instanceof PerformanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('EXAM_SUBJECT_CREATE_FAILED', 'Unable to create exam subject.', {
      status: 500,
      requestId,
    });
  }
}
