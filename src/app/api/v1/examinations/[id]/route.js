import { getClientIp, requireAuth, requireRole } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { parseJsonBody } from '@/lib/validation/common';
import { toExaminationDto } from '@/modules/performance/performance.dto';
import {
  assertClassTeacherCanManageClass,
  getEffectiveRoles,
  resolveTeacherExamScope,
} from '@/modules/performance/performance.permissions';
import {
  examinationIdSchema,
  updateExaminationSchema,
} from '@/modules/performance/performance.schemas';
import {
  getExaminationByIdService,
  hasExamSubjectsForClassesService,
  PerformanceServiceError,
  updateExaminationService,
} from '@/modules/performance/performance.service';

export async function GET(request, context) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const params = await context?.params;
  const parsedId = examinationIdSchema.safeParse(params?.id);
  if (!parsedId.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid examination ID.', {
      status: 400,
      requestId,
    });
  }

  try {
    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const exam = await getExaminationByIdService(dbPerformance, parsedId.data);

    const roles = getEffectiveRoles(auth.session);
    const isAdmin = roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');
    const isTeacher = !isAdmin && roles.includes('TEACHER');

    if (!isAdmin) {
      if (isTeacher) {
        const dbAcademics = auth.workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null;
        const teacherScope = await resolveTeacherExamScope(dbAcademics, auth.session);
        if (!teacherScope.activeSessionId || exam.academicSessionId !== teacherScope.activeSessionId) {
          return jsonError('FORBIDDEN', 'You do not have permission to view this examination.', {
            status: 403,
            requestId,
          });
        }

        const isOwningClassTeacher =
          exam.classId !== null && teacherScope.classTeacherClassIds.includes(exam.classId);
        const isSessionWideForClassTeacher =
          exam.classId === null && teacherScope.classTeacherClassIds.length > 0;

        if (!isOwningClassTeacher && !isSessionWideForClassTeacher) {
          if (!exam.isPublished) {
            return jsonError(
              'FORBIDDEN',
              'You do not have permission to view unpublished examinations.',
              { status: 403, requestId }
            );
          }
          const matchesAssignedClass =
            exam.classId !== null && teacherScope.assignedClassIds.includes(exam.classId);
          const hasAssignedPaper =
            matchesAssignedClass ||
            (await hasExamSubjectsForClassesService(
              dbPerformance,
              exam.id,
              teacherScope.assignedClassIds
            ));
          if (!hasAssignedPaper) {
            return jsonError('FORBIDDEN', 'You do not have permission to view this examination.', {
              status: 403,
              requestId,
            });
          }
        }
      } else if (!exam.isPublished) {
        return jsonError('FORBIDDEN', 'You do not have permission to view unpublished examinations.', {
          status: 403,
          requestId,
        });
      }
    }

    return jsonOk(toExaminationDto(exam, auth.session), { requestId });
  } catch (error) {
    if (error instanceof PerformanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('EXAMINATION_FETCH_FAILED', 'Unable to fetch examination.', {
      status: 500,
      requestId,
    });
  }
}

export async function PATCH(request, context) {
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
  const parsedId = examinationIdSchema.safeParse(params?.id);
  if (!parsedId.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid examination ID.', {
      status: 400,
      requestId,
    });
  }

  const parsedBody = await parseJsonBody(request, updateExaminationSchema, requestId);
  if (!parsedBody.ok) return parsedBody.response;

  try {
    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const roles = getEffectiveRoles(auth.session);
    const isAdmin = roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');

    if (!isAdmin) {
      const existing = await getExaminationByIdService(dbPerformance, parsedId.data);
      if (existing.classId === null) {
        return jsonError(
          'FORBIDDEN',
          'Class teachers cannot modify session-wide examinations.',
          { status: 403, requestId }
        );
      }
      const dbAcademics = auth.workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null;
      const permissionError = await assertClassTeacherCanManageClass(auth.session, {
        dbAcademics,
        academicSessionId: existing.academicSessionId,
        classId: existing.classId,
        requestId,
      });
      if (permissionError) return permissionError;
    }

    const updated = await updateExaminationService(
      dbPerformance,
      auth.workerEnv,
      auth.session,
      parsedId.data,
      parsedBody.data,
      {
        clientIp: getClientIp(request),
        requestId,
      }
    );
    return jsonOk(toExaminationDto(updated, auth.session), { requestId });
  } catch (error) {
    if (error instanceof PerformanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('EXAMINATION_UPDATE_FAILED', 'Unable to update examination.', {
      status: 500,
      requestId,
    });
  }
}
