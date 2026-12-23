import { requireRole } from '@/lib/auth/session';
import { jsonError } from '@/lib/http/response';
import { hasVerifiedParentLink } from '@/modules/students/students.repository';
import {
  assertClassTeacherAssignedToClass,
  assertTeacherAssignedToClass,
  assertTeacherAssignedToClassSubject,
  listActiveTeacherClassIds,
} from '@/modules/teachers/teachers.permissions';
import { findActiveAcademicSessionId } from '@/modules/teachers/teachers.repository';

const MAX_IN_PARAMS = 85;

/**
 * Resolve effective roles respecting single-portal `session.activeRole` when set.
 *
 * @param {{ activeRole?: string | null, roles?: string[] } | null | undefined} session
 * @returns {string[]}
 */
export function getEffectiveRoles(session) {
  if (session?.activeRole) {
    return [session.activeRole];
  }
  return Array.isArray(session?.roles) ? session.roles : [];
}

/**
 * Restrict grading scale and admin-only examination operations to `SUPER_ADMIN` and `COACHING_ADMIN`.
 *
 * @param {{ activeRole?: string | null, roles: string[] }} session
 * @param {string} [requestId]
 * @returns {Response | null}
 */
export function assertCanManagePerformance(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN', 'COACHING_ADMIN'], requestId);
}

/**
 * Resolve active-session `CLASS_TEACHER` and all-assigned `class_id` sets for a teacher session.
 * A teacher who is `CLASS_TEACHER` on Class X and `REGULAR_TEACHER` on Class Y has
 * `classTeacherClassIds: [X]` and `assignedClassIds: [X, Y]`. Fails closed with empty arrays.
 *
 * @param {import('@cloudflare/workers-types').D1Database | null | undefined} dbAcademics
 * @param {{ activeRole?: string | null, roles?: string[], profiles?: { teacherProfileId?: string | null } }} session
 * @returns {Promise<{
 *   isAdmin: boolean,
 *   isTeacher: boolean,
 *   activeSessionId: string | null,
 *   teacherProfileId: string | null,
 *   classTeacherClassIds: string[],
 *   regularOnlyClassIds: string[],
 *   assignedClassIds: string[],
 * }>}
 */
export async function resolveTeacherExamScope(dbAcademics, session) {
  const roles = getEffectiveRoles(session);
  if (roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN')) {
    return {
      isAdmin: true,
      isTeacher: false,
      activeSessionId: null,
      teacherProfileId: session?.profiles?.teacherProfileId ?? null,
      classTeacherClassIds: [],
      regularOnlyClassIds: [],
      assignedClassIds: [],
    };
  }

  const teacherProfileId = session?.profiles?.teacherProfileId ?? null;
  if (!roles.includes('TEACHER') || !teacherProfileId || !dbAcademics) {
    return {
      isAdmin: false,
      isTeacher: roles.includes('TEACHER'),
      activeSessionId: null,
      teacherProfileId,
      classTeacherClassIds: [],
      regularOnlyClassIds: [],
      assignedClassIds: [],
    };
  }

  try {
    const activeSessionId = await findActiveAcademicSessionId(dbAcademics);
    if (!activeSessionId) {
      return {
        isAdmin: false,
        isTeacher: true,
        activeSessionId: null,
        teacherProfileId,
        classTeacherClassIds: [],
        regularOnlyClassIds: [],
        assignedClassIds: [],
      };
    }

    const [classTeacherClassIds, assignedClassIds] = await Promise.all([
      listActiveTeacherClassIds({
        dbAcademics,
        teacherProfileId,
        academicSessionId: activeSessionId,
        category: 'CLASS_TEACHER',
      }),
      listActiveTeacherClassIds({
        dbAcademics,
        teacherProfileId,
        academicSessionId: activeSessionId,
        category: null,
      }),
    ]);

    const ctSet = new Set(classTeacherClassIds);
    const regularOnlyClassIds = assignedClassIds.filter((id) => !ctSet.has(id));

    return {
      isAdmin: false,
      isTeacher: true,
      activeSessionId,
      teacherProfileId,
      classTeacherClassIds,
      regularOnlyClassIds,
      assignedClassIds,
    };
  } catch {
    return {
      isAdmin: false,
      isTeacher: true,
      activeSessionId: null,
      teacherProfileId,
      classTeacherClassIds: [],
      regularOnlyClassIds: [],
      assignedClassIds: [],
    };
  }
}

/**
 * Verify that an admin or an `ACTIVE` `CLASS_TEACHER` may manage examinations, papers,
 * and exam marks for `(academicSessionId, classId)`. `REGULAR_TEACHER` receives `403 FORBIDDEN`.
 * Fails closed with `403 FORBIDDEN` if `dbAcademics` is unavailable.
 *
 * @param {{ activeRole?: string | null, roles: string[], profiles?: { teacherProfileId?: string | null } }} session
 * @param {{
 *   dbAcademics: import('@cloudflare/workers-types').D1Database | null | undefined,
 *   academicSessionId: string,
 *   classId: string,
 *   requestId?: string,
 * }} scope
 * @returns {Promise<Response | null>}
 */
export async function assertClassTeacherCanManageClass(
  session,
  { dbAcademics, academicSessionId, classId, requestId }
) {
  const roles = getEffectiveRoles(session);
  if (roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN')) {
    return null;
  }
  if (!roles.includes('TEACHER')) {
    return jsonError('FORBIDDEN', 'You do not have permission to manage examinations for this class.', {
      status: 403,
      requestId,
    });
  }
  if (!dbAcademics || !academicSessionId || !classId || !session?.profiles?.teacherProfileId) {
    return jsonError(
      'FORBIDDEN',
      'Only assigned class teachers or admins can manage examinations and exam marks for this class.',
      {
        status: 403,
        requestId,
      }
    );
  }

  try {
    return await assertClassTeacherAssignedToClass(
      dbAcademics,
      session,
      { academicSessionId, classId },
      requestId
    );
  } catch {
    return jsonError(
      'FORBIDDEN',
      'Only assigned class teachers or admins can manage examinations and exam marks for this class.',
      {
        status: 403,
        requestId,
      }
    );
  }
}

/**
 * Verify that an admin or an `ACTIVE` `CLASS_TEACHER` may view class exam results for
 * `(academicSessionId, classId)`. `REGULAR_TEACHER` receives `403 FORBIDDEN`.
 * Fails closed with `403 FORBIDDEN` if `dbAcademics` is unavailable.
 *
 * @param {import('@cloudflare/workers-types').D1Database | null | undefined} dbAcademics
 * @param {{ activeRole?: string | null, roles: string[], profiles?: { teacherProfileId?: string | null } }} session
 * @param {{ academicSessionId: string, classId: string }} scope
 * @param {string} [requestId]
 * @returns {Promise<Response | null>}
 */
export async function assertCanViewExamResults(
  dbAcademics,
  session,
  { academicSessionId, classId },
  requestId
) {
  const roles = getEffectiveRoles(session);
  if (roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN')) {
    return null;
  }
  if (!roles.includes('TEACHER')) {
    return jsonError('FORBIDDEN', 'You do not have permission to view exam results for this class.', {
      status: 403,
      requestId,
    });
  }
  if (!dbAcademics || !academicSessionId || !classId || !session?.profiles?.teacherProfileId) {
    return jsonError(
      'FORBIDDEN',
      'Only assigned class teachers or admins can view exam results for this class.',
      {
        status: 403,
        requestId,
      }
    );
  }

  try {
    return await assertClassTeacherAssignedToClass(
      dbAcademics,
      session,
      { academicSessionId, classId },
      requestId
    );
  } catch {
    return jsonError(
      'FORBIDDEN',
      'Only assigned class teachers or admins can view exam results for this class.',
      {
        status: 403,
        requestId,
      }
    );
  }
}

/**
 * Verify that an admin or an `ACTIVE` teacher (`CLASS_TEACHER` or `REGULAR_TEACHER`)
 * is assigned to `(academicSessionId, classId, subjectId)` for daily performance evaluations.
 * Fails closed with `403 FORBIDDEN` if `dbAcademics` is unavailable.
 *
 * @param {import('@cloudflare/workers-types').D1Database | null | undefined} dbAcademics
 * @param {{ activeRole?: string | null, roles: string[], profiles?: { teacherProfileId?: string | null } }} session
 * @param {{ academicSessionId: string, classId: string, subjectId: string }} scope
 * @param {string} [requestId]
 * @returns {Promise<Response | null>}
 */
export async function assertCanAccessClassSubjectPerformance(
  dbAcademics,
  session,
  { academicSessionId, classId, subjectId },
  requestId
) {
  const roles = getEffectiveRoles(session);
  if (roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN')) {
    return null;
  }
  if (!roles.includes('TEACHER')) {
    return jsonError('FORBIDDEN', 'You do not have permission to access this class and subject.', {
      status: 403,
      requestId,
    });
  }

  if (!dbAcademics) {
    return jsonError(
      'FORBIDDEN',
      'You do not have an active assignment for this class and subject.',
      {
        status: 403,
        requestId,
      }
    );
  }

  try {
    return await assertTeacherAssignedToClassSubject(
      dbAcademics,
      session,
      { academicSessionId, classId, subjectId },
      requestId
    );
  } catch {
    return jsonError(
      'FORBIDDEN',
      'You do not have an active assignment for this class and subject.',
      {
        status: 403,
        requestId,
      }
    );
  }
}

/**
 * Verify that an admin or an `ACTIVE` teacher (`CLASS_TEACHER` or `REGULAR_TEACHER`)
 * is assigned to `(academicSessionId, classId)` for `GENERAL` daily performance remarks.
 * Fails closed with `403 FORBIDDEN` if `dbAcademics` is unavailable.
 *
 * @param {import('@cloudflare/workers-types').D1Database | null | undefined} dbAcademics
 * @param {{ activeRole?: string | null, roles: string[], profiles?: { teacherProfileId?: string | null } }} session
 * @param {{ academicSessionId: string, classId: string }} scope
 * @param {string} [requestId]
 * @returns {Promise<Response | null>}
 */
export async function assertCanAccessClassPerformance(
  dbAcademics,
  session,
  { academicSessionId, classId },
  requestId
) {
  const roles = getEffectiveRoles(session);
  if (roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN')) {
    return null;
  }
  if (!roles.includes('TEACHER')) {
    return jsonError('FORBIDDEN', 'You do not have permission to access this class.', {
      status: 403,
      requestId,
    });
  }

  if (!dbAcademics) {
    return jsonError('FORBIDDEN', 'You do not have an active assignment for this class.', {
      status: 403,
      requestId,
    });
  }

  try {
    return await assertTeacherAssignedToClass(
      dbAcademics,
      session,
      { academicSessionId, classId },
      requestId
    );
  } catch {
    return jsonError('FORBIDDEN', 'You do not have an active assignment for this class.', {
      status: 403,
      requestId,
    });
  }
}

/**
 * Check whether a student is actively enrolled in one of `classIds` for `academicSessionId`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {string} studentId
 * @param {string} academicSessionId
 * @param {string[]} classIds
 * @returns {Promise<boolean>}
 */
async function isStudentActivelyEnrolledInClasses(dbStudents, studentId, academicSessionId, classIds) {
  if (!dbStudents || !studentId || !academicSessionId || !Array.isArray(classIds) || classIds.length === 0) {
    return false;
  }
  for (let i = 0; i < classIds.length; i += MAX_IN_PARAMS) {
    const chunk = classIds.slice(i, i + MAX_IN_PARAMS);
    const placeholders = chunk.map(() => '?').join(', ');
    const row = await dbStudents
      .prepare(
        `SELECT 1 AS ok
         FROM enrollments
         WHERE student_id = ?
           AND academic_session_id = ?
           AND enrollment_status = 'ACTIVE'
           AND class_id IN (${placeholders})
         LIMIT 1`
      )
      .bind(studentId, academicSessionId, ...chunk)
      .first();
    if (row?.ok === 1) {
      return true;
    }
  }
  return false;
}

/**
 * Enforce resource-level authorization for reading a student's performance records or exam results:
 * - `SUPER_ADMIN` / `COACHING_ADMIN`: allowed
 * - `STUDENT`: allowed only for own `session.profiles.studentId`
 * - `PARENT`: allowed only for `VERIFIED` linked children in `DB_STUDENTS.parent_students`
 * - `TEACHER`: allowed ONLY when `options.allowClassTeacher` is `true` and the student is actively
 *   enrolled in one of the teacher's active-session `CLASS_TEACHER` classes (`REGULAR_TEACHER` -> `403`)
 * - Others: `403 FORBIDDEN` (fail closed)
 *
 * @param {import('@cloudflare/workers-types').D1Database | null | undefined} dbStudents
 * @param {{ activeRole?: string | null, roles: string[], profiles?: { studentId?: string | null, parentProfileId?: string | null, teacherProfileId?: string | null } }} session
 * @param {string} studentId
 * @param {string} [requestId]
 * @param {{ dbAcademics?: import('@cloudflare/workers-types').D1Database | null, allowClassTeacher?: boolean }} [options]
 * @returns {Promise<Response | null>}
 */
export async function assertCanReadStudentPerformance(
  dbStudents,
  session,
  studentId,
  requestId,
  options = {}
) {
  const roles = getEffectiveRoles(session);

  if (roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN')) {
    return null;
  }

  if (roles.includes('STUDENT') && session?.profiles?.studentId === studentId) {
    return null;
  }

  if (roles.includes('PARENT') && session?.profiles?.parentProfileId && dbStudents && studentId) {
    try {
      const isLinked = await hasVerifiedParentLink(
        dbStudents,
        session.profiles.parentProfileId,
        studentId
      );
      if (isLinked) {
        return null;
      }
    } catch {
      // Fail closed below.
    }
  }

  if (
    options?.allowClassTeacher === true &&
    roles.includes('TEACHER') &&
    session?.profiles?.teacherProfileId &&
    options?.dbAcademics &&
    dbStudents &&
    studentId
  ) {
    try {
      const scope = await resolveTeacherExamScope(options.dbAcademics, session);
      if (scope.activeSessionId && scope.classTeacherClassIds.length > 0) {
        const enrolled = await isStudentActivelyEnrolledInClasses(
          dbStudents,
          studentId,
          scope.activeSessionId,
          scope.classTeacherClassIds
        );
        if (enrolled) {
          return null;
        }
      }
    } catch {
      // Fail closed below.
    }
  }

  return jsonError('FORBIDDEN', 'You do not have permission to access this student performance.', {
    status: 403,
    requestId,
  });
}
