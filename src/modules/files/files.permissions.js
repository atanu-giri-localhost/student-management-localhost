import { requireRole } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { jsonError } from '@/lib/http/response';
import { hasVerifiedParentLink } from '@/modules/students/students.repository';
import {
  findActiveAcademicSessionId,
  hasAnyActiveTeacherClassAssignment,
} from '@/modules/teachers/teachers.repository';

function getEffectiveRoles(session) {
  if (session?.activeRole) {
    return [session.activeRole];
  }
  return Array.isArray(session?.roles) ? session.roles : [];
}

export function assertCanUploadFile(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN', 'COACHING_ADMIN'], requestId);
}

export function assertCanDeleteFile(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN', 'COACHING_ADMIN'], requestId);
}

/**
 * Authorize listing uploaded file metadata (`SUPER_ADMIN`, `COACHING_ADMIN`).
 *
 * @param {{ roles: string[], activeRole?: string | null }} session
 * @param {string} [requestId]
 * @returns {Response | null}
 */
export function assertCanListFiles(session, requestId) {
  return requireRole(session, ['SUPER_ADMIN', 'COACHING_ADMIN'], requestId);
}

/**
 * Authorize reading/downloading a private R2 file object based on its `owner_entity_type` / `owner_entity_id`.
 *
 * @param {{ roles: string[], profiles?: { studentId?: string | null, parentProfileId?: string | null, teacherProfileId?: string | null } }} session
 * @param {{ category?: string | null, ownerEntityType: string | null, ownerEntityId: string | null }} fileRecord
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {string} [requestId]
 * @param {Record<string, unknown> | null} [workerEnv]
 * @returns {Promise<Response | null>}
 */
export async function assertCanReadFile(
  session,
  fileRecord,
  dbStudents,
  requestId,
  workerEnv = null
) {
  const roles = getEffectiveRoles(session);

  if (roles.includes('SUPER_ADMIN') || roles.includes('COACHING_ADMIN')) {
    return null;
  }

  if (
    roles.includes('STUDENT') &&
    fileRecord.ownerEntityType === 'STUDENT' &&
    fileRecord.ownerEntityId &&
    fileRecord.ownerEntityId === session?.profiles?.studentId
  ) {
    return null;
  }

  if (roles.includes('PARENT') && session?.profiles?.parentProfileId) {
    if (
      fileRecord.ownerEntityType === 'PARENT' &&
      fileRecord.ownerEntityId === session.profiles.parentProfileId
    ) {
      return null;
    }
    if (fileRecord.ownerEntityType === 'STUDENT' && fileRecord.ownerEntityId) {
      const isLinked = await hasVerifiedParentLink(
        dbStudents,
        session.profiles.parentProfileId,
        fileRecord.ownerEntityId
      );
      if (isLinked) {
        return null;
      }
    }
  }

  if (roles.includes('TEACHER') && session?.profiles?.teacherProfileId) {
    const teacherProfileId = session.profiles.teacherProfileId;

    if (
      fileRecord.ownerEntityType === 'TEACHER' &&
      fileRecord.ownerEntityId === teacherProfileId
    ) {
      return null;
    }

    if (
      fileRecord.category === 'STUDENT_PHOTO' &&
      fileRecord.ownerEntityType === 'STUDENT' &&
      fileRecord.ownerEntityId &&
      dbStudents &&
      workerEnv
    ) {
      try {
        const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);
        const activeSessionId = await findActiveAcademicSessionId(dbAcademics);
        if (activeSessionId) {
          const enrollmentRow = await dbStudents
            .prepare(
              `SELECT class_id
               FROM enrollments
               WHERE student_id = ?
                 AND academic_session_id = ?
                 AND enrollment_status = 'ACTIVE'
               LIMIT 1`
            )
            .bind(fileRecord.ownerEntityId, activeSessionId)
            .first();

          if (enrollmentRow?.class_id) {
            const isAssigned = await hasAnyActiveTeacherClassAssignment(
              dbAcademics,
              teacherProfileId,
              activeSessionId,
              enrollmentRow.class_id
            );
            if (isAssigned) {
              return null;
            }
          }
        }
      } catch {
        // Fail closed on DB errors.
      }
    }
  }

  return jsonError('FORBIDDEN', 'You do not have permission to access this file.', {
    status: 403,
    requestId,
  });
}
