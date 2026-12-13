/**
 * Role-scoped Data Transfer Objects (DTOs) for the Teachers module.
 */

/**
 * @typedef {object} TeacherAssignmentDto
 * @property {string} id
 * @property {string} teacherProfileId
 * @property {string} academicSessionId
 * @property {string} classId
 * @property {string} subjectId
 * @property {string} responsibilityCategory
 * @property {string | null} className
 * @property {string | null} classSection
 * @property {string | null} subjectName
 * @property {string | null} subjectCode
 * @property {string} createdAt
 */

/**
 * @typedef {object} TeacherProfileDto
 * @property {string} id
 * @property {string} userId
 * @property {string} employeeCode
 * @property {string} fullName
 * @property {string | null} qualification
 * @property {string | null} specialization
 * @property {string} joiningDate
 * @property {string} employmentStatus
 * @property {string | null} photoFileId
 * @property {string} createdAt
 */

/**
 * @typedef {TeacherProfileDto & { assignments: TeacherAssignmentDto[] }} TeacherDetailDto
 */

/**
 * @typedef {object} RosterStudentDto
 * @property {string} enrollmentId
 * @property {string} studentId
 * @property {string} admissionNumber
 * @property {string} fullName
 * @property {string | null} rollNumber
 * @property {string} enrollmentStatus
 * @property {string} lifecycleStatus
 * @property {string | null} photoFileId
 */

/**
 * Project a teacher assignment row into a normalized DTO.
 *
 * @param {Record<string, any> | null} assignment
 * @returns {TeacherAssignmentDto | null}
 */
export function toTeacherAssignmentDto(assignment) {
  if (!assignment) return null;
  return {
    id: assignment.id,
    teacherProfileId: assignment.teacherProfileId,
    academicSessionId: assignment.academicSessionId,
    classId: assignment.classId,
    subjectId: assignment.subjectId,
    responsibilityCategory: assignment.responsibilityCategory,
    className: assignment.className ?? null,
    classSection: assignment.classSection ?? null,
    subjectName: assignment.subjectName ?? null,
    subjectCode: assignment.subjectCode ?? null,
    createdAt: assignment.createdAt,
  };
}

/**
 * Project a teacher profile summary row into a normalized DTO.
 *
 * @param {Record<string, any> | null} teacher
 * @returns {TeacherProfileDto | null}
 */
export function toTeacherProfileDto(teacher) {
  if (!teacher) return null;
  return {
    id: teacher.id,
    userId: teacher.userId,
    employeeCode: teacher.employeeCode,
    fullName: teacher.fullName,
    qualification: teacher.qualification ?? null,
    specialization: teacher.specialization ?? null,
    joiningDate: teacher.joiningDate,
    employmentStatus: teacher.employmentStatus,
    photoFileId: teacher.photoFileId ?? null,
    createdAt: teacher.createdAt,
  };
}

/**
 * Project a teacher profile with assignments into a normalized detail DTO.
 *
 * @param {Record<string, any> | null} teacher
 * @returns {TeacherDetailDto | null}
 */
export function toTeacherDetailDto(teacher) {
  if (!teacher) return null;
  return {
    ...toTeacherProfileDto(teacher),
    assignments: Array.isArray(teacher.assignments)
      ? teacher.assignments.map(toTeacherAssignmentDto)
      : [],
  };
}

/**
 * Project an active class roster student row into a narrowly scoped DTO.
 *
 * @param {Record<string, any> | null} row
 * @returns {RosterStudentDto | null}
 */
export function toRosterStudentDto(row) {
  if (!row) return null;
  return {
    enrollmentId: row.enrollmentId,
    studentId: row.studentId,
    admissionNumber: row.admissionNumber,
    fullName: row.fullName,
    rollNumber: row.rollNumber ?? null,
    enrollmentStatus: row.enrollmentStatus,
    lifecycleStatus: row.lifecycleStatus,
    photoFileId: row.photoFileId ?? null,
  };
}
