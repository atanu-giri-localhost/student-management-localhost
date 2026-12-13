import { requireRole } from '@/lib/auth/session';
import { jsonError } from '@/lib/http/response';
import { hasVerifiedParentLink } from '@/modules/students/students.repository';
import {
  assertTeacherAssignedToClass,
  assertTeacherAssignedToClassSubject,
} from '@/modules/teachers/teachers.permissions';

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
 * Restrict examination and grading scale administration to `SUPER_ADMIN` and `COACHING_ADMIN`.
 *
 * @param {{ activeRole?: string | null, roles: string[] }} session
 * @param {string} [requestId]
 * @returns {Response | null}
 */
export function assertCanManagePerformance(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN', 'COACHING_ADMIN'], requestId);
}

/**
 * Verify that an admin or an `ACTIVE` teacher is assigned to `(academicSessionId, classId, subjectId)`.
 * Fails closed with `403 FORBIDDEN` if `dbAcademics` is unavailable.
 *
 * @param {import('@cloudflare/workers-types').D1Database | null | undefined} dbAcademics
 * @param {{ roles: string[], profiles?: { teacherProfileId?: string | null } }} session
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
 * Verify that an admin or an `ACTIVE` teacher is assigned to `(academicSessionId, classId)`.
 * Fails closed with `403 FORBIDDEN` if `dbAcademics` is unavailable.
 *
 * @param {import('@cloudflare/workers-types').D1Database | null | undefined} dbAcademics
 * @param {{ roles: string[], profiles?: { teacherProfileId?: string | null } }} session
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
 * Enforce resource-level authorization for reading a student's performance records or exam results:
 * - `SUPER_ADMIN` / `COACHING_ADMIN`: allowed
 * - `STUDENT`: allowed only for own `session.profiles.studentId`
 * - `PARENT`: allowed only for `VERIFIED` linked children in `DB_STUDENTS.parent_students`
 * - Others: `403 FORBIDDEN` (fail closed)
 *
 * @param {import('@cloudflare/workers-types').D1Database | null | undefined} dbStudents
 * @param {{ roles: string[], profiles?: { studentId?: string | null, parentProfileId?: string | null } }} session
 * @param {string} studentId
 * @param {string} [requestId]
 * @returns {Promise<Response | null>}
 */
export async function assertCanReadStudentPerformance(dbStudents, session, studentId, requestId) {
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

  return jsonError('FORBIDDEN', 'You do not have permission to access this student performance.', {
    status: 403,
    requestId,
  });
}
