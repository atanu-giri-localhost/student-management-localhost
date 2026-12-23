import { requireRole } from '@/lib/auth/session';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { jsonError } from '@/lib/http/response';
import { listVerifiedChildrenForParent } from '@/modules/parents/parents.repository';
import { getEffectiveRoles } from '@/modules/performance/performance.permissions';
import { hasVerifiedParentLink } from '@/modules/students/students.repository';
import {
  findActiveAcademicSessionId,
  findActiveTeacherAssignmentsForSession,
} from '@/modules/teachers/teachers.repository';

function forbidden(message, requestId) {
  return jsonError('FORBIDDEN', message, {
    status: 403,
    requestId,
  });
}

function isAdminRoles(roles) {
  return roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN');
}

/**
 * Restrict school result creation, edits, and deletions strictly to
 * `SUPER_ADMIN` and `COACHING_ADMIN`.
 *
 * @param {{ activeRole?: string | null, assignedRoles?: string[], roles?: string[] }} session
 * @param {string} [requestId]
 * @returns {Response | null}
 */
export function assertCanManageSchoolResults(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN', 'COACHING_ADMIN'], requestId);
}

/**
 * Resolve the caller's server-enforced read scope for `GET /api/v1/school-results`.
 * Respects `session.activeRole` via `getEffectiveRoles(session)` and fails closed on missing bindings.
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {{ activeRole?: string | null, roles?: string[], profiles?: { studentId?: string | null, parentProfileId?: string | null, teacherProfileId?: string | null } }} session
 * @param {{ academicSessionId?: string, classId?: string, studentId?: string }} query
 * @param {string} [requestId]
 * @returns {Promise<
 *   | { ok: true, scope: { mode: 'ADMIN' } }
 *   | { ok: true, scope: { mode: 'STUDENT', studentIds: string[] } }
 *   | { ok: true, scope: { mode: 'PARENT', studentIds: string[] } }
 *   | { ok: true, scope: { mode: 'TEACHER', academicSessionId: string | null, classIds: string[] } }
 *   | { ok: false, response: Response }
 * >}
 */
export async function resolveSchoolResultsReadScope(workerEnv, session, query, requestId) {
  const roles = getEffectiveRoles(session);

  if (isAdminRoles(roles)) {
    return { ok: true, scope: { mode: 'ADMIN' } };
  }

  if (roles.includes('STUDENT')) {
    const ownStudentId = session?.profiles?.studentId ?? null;
    if (!ownStudentId) {
      return {
        ok: false,
        response: forbidden('A valid student profile is required to view school results.', requestId),
      };
    }
    if (query?.studentId && query.studentId !== ownStudentId) {
      return {
        ok: false,
        response: forbidden('Students can only view their own school results.', requestId),
      };
    }
    return { ok: true, scope: { mode: 'STUDENT', studentIds: [ownStudentId] } };
  }

  if (roles.includes('PARENT')) {
    const parentProfileId = session?.profiles?.parentProfileId ?? null;
    const dbStudents = /** @type {import('@cloudflare/workers-types').D1Database | null} */ (
      workerEnv?.[D1_BINDINGS.STUDENTS] ?? null
    );
    if (!parentProfileId || !dbStudents) {
      return {
        ok: false,
        response: forbidden('You do not have permission to view school results.', requestId),
      };
    }

    try {
      if (query?.studentId) {
        const isLinked = await hasVerifiedParentLink(dbStudents, parentProfileId, query.studentId);
        if (!isLinked) {
          return {
            ok: false,
            response: forbidden(
              'Parents can only view school results for verified linked children.',
              requestId
            ),
          };
        }
        return { ok: true, scope: { mode: 'PARENT', studentIds: [query.studentId] } };
      }

      const children = await listVerifiedChildrenForParent(dbStudents, parentProfileId);
      const studentIds = [...new Set(children.map((child) => child.studentId).filter(Boolean))];
      return { ok: true, scope: { mode: 'PARENT', studentIds } };
    } catch {
      return {
        ok: false,
        response: forbidden('You do not have permission to view school results.', requestId),
      };
    }
  }

  if (roles.includes('TEACHER')) {
    const teacherProfileId = session?.profiles?.teacherProfileId ?? null;
    const dbAcademics = /** @type {import('@cloudflare/workers-types').D1Database | null} */ (
      workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null
    );
    if (!teacherProfileId || !dbAcademics) {
      return {
        ok: false,
        response: forbidden('You do not have permission to view school results.', requestId),
      };
    }

    try {
      const activeSessionId = await findActiveAcademicSessionId(dbAcademics);
      if (!activeSessionId) {
        if (query?.classId || query?.academicSessionId) {
          return {
            ok: false,
            response: forbidden(
              'You do not have an active assignment for this class or academic session.',
              requestId
            ),
          };
        }
        return { ok: true, scope: { mode: 'TEACHER', academicSessionId: null, classIds: [] } };
      }

      if (query?.academicSessionId && query.academicSessionId !== activeSessionId) {
        return {
          ok: false,
          response: forbidden(
            'Teachers can only view school results for the active academic session.',
            requestId
          ),
        };
      }

      const assignments = await findActiveTeacherAssignmentsForSession(
        dbAcademics,
        teacherProfileId,
        activeSessionId
      );
      const classIds = [...new Set(assignments.map((a) => a.classId).filter(Boolean))];

      if (query?.classId && !classIds.includes(query.classId)) {
        return {
          ok: false,
          response: forbidden('You do not have an active assignment for this class.', requestId),
        };
      }

      return {
        ok: true,
        scope: { mode: 'TEACHER', academicSessionId: activeSessionId, classIds },
      };
    } catch {
      return {
        ok: false,
        response: forbidden('You do not have permission to view school results.', requestId),
      };
    }
  }

  return {
    ok: false,
    response: forbidden('You do not have permission to view school results.', requestId),
  };
}

/**
 * Enforce resource-level read authorization for a single `school_results` record.
 * Fails closed with `403 FORBIDDEN` when scope bindings or profile links are missing.
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {{ activeRole?: string | null, roles?: string[], profiles?: { studentId?: string | null, parentProfileId?: string | null, teacherProfileId?: string | null } }} session
 * @param {{ studentId: string, academicSessionId: string, classId: string }} schoolResult
 * @param {string} [requestId]
 * @returns {Promise<Response | null>}
 */
export async function assertCanReadSchoolResultRecord(
  workerEnv,
  session,
  schoolResult,
  requestId
) {
  const roles = getEffectiveRoles(session);

  if (isAdminRoles(roles)) {
    return null;
  }

  if (roles.includes('STUDENT')) {
    if (session?.profiles?.studentId && session.profiles.studentId === schoolResult.studentId) {
      return null;
    }
    return forbidden('You do not have permission to view this school result.', requestId);
  }

  if (roles.includes('PARENT')) {
    const parentProfileId = session?.profiles?.parentProfileId ?? null;
    const dbStudents = /** @type {import('@cloudflare/workers-types').D1Database | null} */ (
      workerEnv?.[D1_BINDINGS.STUDENTS] ?? null
    );
    if (parentProfileId && dbStudents && schoolResult?.studentId) {
      try {
        const isLinked = await hasVerifiedParentLink(
          dbStudents,
          parentProfileId,
          schoolResult.studentId
        );
        if (isLinked) {
          return null;
        }
      } catch {
        // Fail closed below.
      }
    }
    return forbidden('You do not have permission to view this school result.', requestId);
  }

  if (roles.includes('TEACHER')) {
    const teacherProfileId = session?.profiles?.teacherProfileId ?? null;
    const dbAcademics = /** @type {import('@cloudflare/workers-types').D1Database | null} */ (
      workerEnv?.[D1_BINDINGS.ACADEMICS] ?? null
    );
    if (teacherProfileId && dbAcademics) {
      try {
        const activeSessionId = await findActiveAcademicSessionId(dbAcademics);
        if (activeSessionId && schoolResult.academicSessionId === activeSessionId) {
          const assignments = await findActiveTeacherAssignmentsForSession(
            dbAcademics,
            teacherProfileId,
            activeSessionId
          );
          if (assignments.some((a) => a.classId === schoolResult.classId)) {
            return null;
          }
        }
      } catch {
        // Fail closed below.
      }
    }
    return forbidden('You do not have permission to view this school result.', requestId);
  }

  return forbidden('You do not have permission to view this school result.', requestId);
}
