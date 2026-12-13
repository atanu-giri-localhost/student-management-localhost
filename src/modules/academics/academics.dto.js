/**
 * Role-scoped Data Transfer Objects (DTOs) for the Academics module
 * (`academic_sessions`, `classes`, `class_subjects`, `subjects`).
 */

/**
 * @typedef {object} AcademicSessionDto
 * @property {string} id
 * @property {string} name
 * @property {string} startDate
 * @property {string} endDate
 * @property {boolean} isActive
 * @property {string} createdAt
 */

/**
 * @typedef {object} ClassDto
 * @property {string} id
 * @property {string} name
 * @property {number} gradeLevel
 * @property {string | null} section
 */

/**
 * @typedef {object} SubjectDto
 * @property {string} id
 * @property {string} name
 * @property {string} code
 * @property {string} createdAt
 */

/**
 * @typedef {object} ClassSubjectDto
 * @property {string} id
 * @property {string} academicSessionId
 * @property {string | null} academicSessionName
 * @property {string} classId
 * @property {string} subjectId
 * @property {string | null} subjectName
 * @property {string | null} subjectCode
 */

/**
 * Project an academic session record into a normalized DTO.
 *
 * @param {{
 *   id: string,
 *   name: string,
 *   startDate: string,
 *   endDate: string,
 *   isActive: boolean,
 *   createdAt: string,
 * } | null} session
 * @returns {AcademicSessionDto | null}
 */
export function toAcademicSessionDto(session) {
  if (!session) return null;
  return {
    id: session.id,
    name: session.name,
    startDate: session.startDate,
    endDate: session.endDate,
    isActive: Boolean(session.isActive),
    createdAt: session.createdAt,
  };
}

/**
 * Project a class record into a normalized DTO.
 *
 * @param {{ id: string, name: string, gradeLevel: number, section?: string | null } | null} cls
 * @returns {ClassDto | null}
 */
export function toClassDto(cls) {
  if (!cls) return null;
  return {
    id: cls.id,
    name: cls.name,
    gradeLevel: Number(cls.gradeLevel),
    section: cls.section ?? null,
  };
}

/**
 * Project a subject record into a normalized DTO.
 *
 * @param {{ id: string, name: string, code: string, createdAt: string } | null} subject
 * @returns {SubjectDto | null}
 */
export function toSubjectDto(subject) {
  if (!subject) return null;
  return {
    id: subject.id,
    name: subject.name,
    code: subject.code,
    createdAt: subject.createdAt,
  };
}

/**
 * Project a class-subject mapping record into a normalized DTO.
 *
 * @param {{
 *   id: string,
 *   academicSessionId: string,
 *   academicSessionName?: string | null,
 *   classId: string,
 *   subjectId: string,
 *   subjectName?: string | null,
 *   subjectCode?: string | null,
 * } | null} mapping
 * @returns {ClassSubjectDto | null}
 */
export function toClassSubjectDto(mapping) {
  if (!mapping) return null;
  return {
    id: mapping.id,
    academicSessionId: mapping.academicSessionId,
    academicSessionName: mapping.academicSessionName ?? null,
    classId: mapping.classId,
    subjectId: mapping.subjectId,
    subjectName: mapping.subjectName ?? null,
    subjectCode: mapping.subjectCode ?? null,
  };
}
