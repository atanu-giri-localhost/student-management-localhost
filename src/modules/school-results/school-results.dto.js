/**
 * Role-scoped Data Transfer Object (DTO) mappers for the School Results domain.
 * Strips internal staff user IDs from student and parent payloads.
 */

/**
 * @typedef {Object} SchoolResultSubjectDto
 * @property {string} id
 * @property {string} schoolResultId
 * @property {string} subjectName
 * @property {number | null} marksObtained
 * @property {number} maxMarks
 * @property {boolean} isAbsent
 * @property {string | null} remarks
 */

/**
 * @typedef {Object} SchoolResultDto
 * @property {string} id
 * @property {string} academicSessionId
 * @property {string | null} sessionName
 * @property {string} classId
 * @property {string | null} className
 * @property {string | null} classSection
 * @property {string} enrollmentId
 * @property {string} studentId
 * @property {string | null} studentName
 * @property {string | null} admissionNumber
 * @property {string | null} schoolName
 * @property {string} examName
 * @property {'UNIT_TEST' | 'HALF_YEARLY' | 'FINAL' | 'PRE_BOARD' | 'BOARD' | 'OTHER'} termType
 * @property {string | null} examDate
 * @property {number} totalObtained
 * @property {number} totalMax
 * @property {number} percentage
 * @property {string | null} gradeLabel
 * @property {string | null} remarks
 * @property {SchoolResultSubjectDto[]} subjects
 * @property {string | null} [recordedByUserId]
 * @property {string | null} [updatedByUserId]
 * @property {string} createdAt
 * @property {string} updatedAt
 */

function resolveRoles(sessionOrRoles) {
  if (Array.isArray(sessionOrRoles)) {
    return sessionOrRoles;
  }
  if (sessionOrRoles?.activeRole) {
    return [sessionOrRoles.activeRole];
  }
  return Array.isArray(sessionOrRoles?.roles) ? sessionOrRoles.roles : [];
}

function isStaffRole(sessionOrRoles) {
  const roles = resolveRoles(sessionOrRoles);
  return (
    roles.includes('SUPER_ADMIN') ||
    roles.includes('COACHING_ADMIN') ||
    roles.includes('TEACHER')
  );
}

/**
 * Project a single school result subject line item.
 *
 * @param {Record<string, any>} subject
 * @returns {SchoolResultSubjectDto}
 */
export function toSchoolResultSubjectDto(subject) {
  return {
    id: subject.id,
    schoolResultId: subject.schoolResultId,
    subjectName: subject.subjectName,
    marksObtained:
      subject.marksObtained === null || subject.marksObtained === undefined
        ? null
        : Number(subject.marksObtained),
    maxMarks: Number(subject.maxMarks),
    isAbsent: Boolean(subject.isAbsent),
    remarks: subject.remarks ?? null,
  };
}

/**
 * Project a school result entity along with its hydrated labels and subjects.
 *
 * @param {Record<string, any>} record
 * @param {{ roles?: string[], activeRole?: string | null } | string[]} [sessionOrRoles]
 * @returns {SchoolResultDto}
 */
export function toSchoolResultDto(record, sessionOrRoles) {
  const base = {
    id: record.id,
    academicSessionId: record.academicSessionId,
    sessionName: record.sessionName ?? null,
    classId: record.classId,
    className: record.className ?? null,
    classSection: record.classSection ?? null,
    enrollmentId: record.enrollmentId,
    studentId: record.studentId,
    studentName: record.studentName ?? null,
    admissionNumber: record.admissionNumber ?? null,
    schoolName: record.schoolName ?? null,
    examName: record.examName,
    termType: record.termType,
    examDate: record.examDate ?? null,
    totalObtained: Number(record.totalObtained),
    totalMax: Number(record.totalMax),
    percentage: Number(record.percentage),
    gradeLabel: record.gradeLabel ?? null,
    remarks: record.remarks ?? null,
    subjects: Array.isArray(record.subjects)
      ? record.subjects.map(toSchoolResultSubjectDto)
      : [],
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };

  if (isStaffRole(sessionOrRoles)) {
    return {
      ...base,
      recordedByUserId: record.recordedByUserId ?? null,
      updatedByUserId: record.updatedByUserId ?? null,
    };
  }

  return base;
}
