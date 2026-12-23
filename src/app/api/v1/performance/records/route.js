import { getClientIp, requireAuth, requireRole } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues, parseJsonBody } from '@/lib/validation/common';
import {
  assertCanAccessClassPerformance,
  assertCanAccessClassSubjectPerformance,
  assertCanReadStudentPerformance,
  getEffectiveRoles,
  resolveTeacherExamScope,
} from '@/modules/performance/performance.permissions';
import { toPerformanceRecordDto } from '@/modules/performance/performance.dto';
import {
  createPerformanceRecordSchema,
  listPerformanceRecordsQuerySchema,
} from '@/modules/performance/performance.schemas';
import {
  createPerformanceRecordService,
  listPerformanceRecordsService,
  PerformanceServiceError,
} from '@/modules/performance/performance.service';

const MAX_IN_PARAMS = 85;

async function listActiveEnrollmentRowsForClasses(dbStudents, academicSessionId, classIds) {
  const rows = [];
  for (let i = 0; i < classIds.length; i += MAX_IN_PARAMS) {
    const chunk = classIds.slice(i, i + MAX_IN_PARAMS);
    const placeholders = chunk.map(() => '?').join(', ');
    const res = await dbStudents
      .prepare(
        `SELECT id, student_id
         FROM enrollments
         WHERE academic_session_id = ?
           AND enrollment_status = 'ACTIVE'
           AND class_id IN (${placeholders})`
      )
      .bind(academicSessionId, ...chunk)
      .all();
    rows.push(...(res.results || []));
  }
  return rows;
}

export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const sp = new URL(request.url).searchParams;
  const parsedQuery = listPerformanceRecordsQuerySchema.safeParse({
    page: sp.get('page') ?? undefined,
    pageSize: sp.get('pageSize') ?? undefined,
    enrollmentId: sp.get('enrollmentId') ?? undefined,
    studentId: sp.get('studentId') ?? undefined,
    academicSessionId: sp.get('academicSessionId') ?? undefined,
    teacherProfileId: sp.get('teacherProfileId') ?? undefined,
    subjectId: sp.get('subjectId') ?? undefined,
    category: sp.get('category') ?? undefined,
    fromDate: sp.get('fromDate') ?? undefined,
    toDate: sp.get('toDate') ?? undefined,
  });
  if (!parsedQuery.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid performance records list query parameters.', {
      status: 400,
      details: formatZodIssues(parsedQuery.error),
      requestId,
    });
  }

  const roles = getEffectiveRoles(auth.session);
  const isAdmin = roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');
  const isTeacher = roles.includes('TEACHER');

  let effectiveQuery = parsedQuery.data;

  if (!isAdmin) {
    if (isTeacher && auth.session?.profiles?.teacherProfileId) {
      const ownTeacherId = auth.session.profiles.teacherProfileId;
      const dbAcademics = auth.workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null;
      const teacherScope = await resolveTeacherExamScope(dbAcademics, auth.session);

      if (teacherScope.classTeacherClassIds.length === 0) {
        if (parsedQuery.data.teacherProfileId && parsedQuery.data.teacherProfileId !== ownTeacherId) {
          return jsonError(
            'FORBIDDEN',
            'Teachers can only list performance records they created.',
            { status: 403, requestId }
          );
        }
        effectiveQuery = { ...parsedQuery.data, teacherProfileId: ownTeacherId };
      } else if (
        parsedQuery.data.academicSessionId &&
        parsedQuery.data.academicSessionId !== teacherScope.activeSessionId
      ) {
        if (parsedQuery.data.teacherProfileId && parsedQuery.data.teacherProfileId !== ownTeacherId) {
          return jsonError(
            'FORBIDDEN',
            'Class teachers can only view other teachers\' remarks for the active academic session.',
            { status: 403, requestId }
          );
        }
        effectiveQuery = { ...parsedQuery.data, teacherProfileId: ownTeacherId };
      } else {
        const dbStudents = auth.workerEnv?.[D1_BINDINGS.STUDENTS] ?? null;
        if (!dbStudents) {
          return jsonError(
            'FORBIDDEN',
            'You do not have permission to list these performance records.',
            { status: 403, requestId }
          );
        }

        let ctEnrollmentRows = [];
        try {
          ctEnrollmentRows = await listActiveEnrollmentRowsForClasses(
            dbStudents,
            teacherScope.activeSessionId,
            teacherScope.classTeacherClassIds
          );
        } catch {
          return jsonError(
            'FORBIDDEN',
            'You do not have permission to list these performance records.',
            { status: 403, requestId }
          );
        }
        const ctEnrollmentIds = ctEnrollmentRows.map((r) => r.id);
        const requestedOtherTeacher =
          Boolean(parsedQuery.data.teacherProfileId) &&
          parsedQuery.data.teacherProfileId !== ownTeacherId;

        if (parsedQuery.data.studentId) {
          const studentCtEnrollmentIds = ctEnrollmentRows
            .filter((r) => r.student_id === parsedQuery.data.studentId)
            .map((r) => r.id);
          const enrollmentAllowed =
            !parsedQuery.data.enrollmentId ||
            studentCtEnrollmentIds.includes(parsedQuery.data.enrollmentId);

          if (studentCtEnrollmentIds.length > 0 && enrollmentAllowed) {
            effectiveQuery = {
              ...parsedQuery.data,
              enrollmentIds: studentCtEnrollmentIds,
            };
          } else if (requestedOtherTeacher) {
            return jsonError(
              'FORBIDDEN',
              'You can only view other teachers\' remarks for students actively enrolled in your assigned class-teacher class.',
              { status: 403, requestId }
            );
          } else {
            effectiveQuery = { ...parsedQuery.data, teacherProfileId: ownTeacherId };
          }
        } else if (parsedQuery.data.enrollmentId) {
          if (ctEnrollmentIds.includes(parsedQuery.data.enrollmentId)) {
            effectiveQuery = { ...parsedQuery.data };
          } else if (requestedOtherTeacher) {
            return jsonError(
              'FORBIDDEN',
              'You can only view other teachers\' remarks for students actively enrolled in your assigned class-teacher class.',
              { status: 403, requestId }
            );
          } else {
            effectiveQuery = { ...parsedQuery.data, teacherProfileId: ownTeacherId };
          }
        } else if (requestedOtherTeacher) {
          effectiveQuery = {
            ...parsedQuery.data,
            enrollmentIds: ctEnrollmentIds,
          };
        } else if (parsedQuery.data.teacherProfileId === ownTeacherId) {
          effectiveQuery = { ...parsedQuery.data, teacherProfileId: ownTeacherId };
        } else {
          effectiveQuery = {
            ...parsedQuery.data,
            enrollmentIds: ctEnrollmentIds,
            includeOwnTeacherProfileId: ownTeacherId,
          };
        }
      }
    } else if (parsedQuery.data.studentId) {
      const dbStudents = auth.workerEnv?.[D1_BINDINGS.STUDENTS] ?? null;
      const permissionError = await assertCanReadStudentPerformance(
        dbStudents,
        auth.session,
        parsedQuery.data.studentId,
        requestId
      );
      if (permissionError) return permissionError;

      if (parsedQuery.data.enrollmentId) {
        try {
          const ownedEnrollment = await dbStudents
            .prepare('SELECT 1 AS ok FROM enrollments WHERE id = ? AND student_id = ? LIMIT 1')
            .bind(parsedQuery.data.enrollmentId, parsedQuery.data.studentId)
            .first();
          if (!ownedEnrollment) {
            return jsonError(
              'FORBIDDEN',
              'You do not have permission to access this enrollment performance.',
              { status: 403, requestId }
            );
          }
        } catch {
          return jsonError(
            'FORBIDDEN',
            'You do not have permission to access this enrollment performance.',
            { status: 403, requestId }
          );
        }
      }
    } else {
      return jsonError(
        'FORBIDDEN',
        'You do not have permission to list these performance records.',
        { status: 403, requestId }
      );
    }
  }

  try {
    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const { records, total } = await listPerformanceRecordsService(
      dbPerformance,
      auth.workerEnv,
      effectiveQuery
    );
    return jsonPaginated(
      records.map((rec) => toPerformanceRecordDto(rec, auth.session)),
      { page: effectiveQuery.page, pageSize: effectiveQuery.pageSize, total },
      { requestId }
    );
  } catch (error) {
    if (error instanceof PerformanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('PERFORMANCE_RECORDS_LIST_FAILED', 'Unable to list performance records.', {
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

  const parsed = await parseJsonBody(request, createPerformanceRecordSchema, requestId);
  if (!parsed.ok) return parsed.response;

  try {
    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const enrollment = await dbStudents
      .prepare(
        `SELECT id, academic_session_id, class_id
         FROM enrollments
         WHERE id = ?
         LIMIT 1`
      )
      .bind(parsed.data.enrollmentId)
      .first();

    if (!enrollment) {
      return jsonError('VALIDATION_ERROR', 'Referenced enrollment does not exist.', {
        status: 400,
        requestId,
      });
    }

    const dbAcademics = auth.workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null;
    const permissionError = parsed.data.subjectId
      ? await assertCanAccessClassSubjectPerformance(
          dbAcademics,
          auth.session,
          {
            academicSessionId: enrollment.academic_session_id,
            classId: enrollment.class_id,
            subjectId: parsed.data.subjectId,
          },
          requestId
        )
      : await assertCanAccessClassPerformance(
          dbAcademics,
          auth.session,
          {
            academicSessionId: enrollment.academic_session_id,
            classId: enrollment.class_id,
          },
          requestId
        );
    if (permissionError) return permissionError;

    const dbPerformance = getDomainDb(auth.workerEnv, D1_BINDINGS.PERFORMANCE);
    const created = await createPerformanceRecordService(
      dbPerformance,
      auth.workerEnv,
      auth.session,
      parsed.data,
      {
        clientIp: getClientIp(request),
        requestId,
      }
    );
    return jsonOk(toPerformanceRecordDto(created, auth.session), { status: 201, requestId });
  } catch (error) {
    if (error instanceof PerformanceServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('PERFORMANCE_RECORD_CREATE_FAILED', 'Unable to create performance record.', {
      status: 500,
      requestId,
    });
  }
}
