/**
 * Role-scoped Data Transfer Objects (DTOs) for the Students & Enrollments module.
 */

/**
 * @typedef {object} StudentListItemDto
 * @property {string} id
 * @property {string | null} userId
 * @property {string} admissionNumber
 * @property {string} fullName
 * @property {string} dateOfBirth
 * @property {'Male' | 'Female' | 'Other'} gender
 * @property {string | null} bloodGroup
 * @property {string | null} photoFileId
 * @property {string | null} contactPhone
 * @property {string | null} residentialAddress
 * @property {string} emergencyContactName
 * @property {string} emergencyContactPhone
 * @property {'ACTIVE' | 'INACTIVE' | 'ALUMNI' | 'LEFT'} lifecycleStatus
 * @property {string} admissionDate
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {string | null} classId
 * @property {string | null} rollNumber
 */

/**
 * @typedef {object} EnrollmentDto
 * @property {string} id
 * @property {string} [studentId]
 * @property {string} academicSessionId
 * @property {string} classId
 * @property {string | null} rollNumber
 * @property {'ACTIVE' | 'PROMOTED' | 'REPEATED' | 'TRANSFERRED' | 'LEFT'} enrollmentStatus
 * @property {string} startDate
 * @property {string | null} endDate
 * @property {string} createdAt
 */

/**
 * @typedef {object} StudentGuardianDto
 * @property {string} linkId
 * @property {string} parentProfileId
 * @property {string} fullName
 * @property {string} phoneNormalized
 * @property {'Father' | 'Mother' | 'Guardian'} relationshipType
 * @property {boolean} isPrimary
 * @property {'VERIFIED' | 'PENDING'} verificationStatus
 */

/**
 * @typedef {object} StudentDetailDto
 * @property {string} id
 * @property {string | null} userId
 * @property {string} admissionNumber
 * @property {string} fullName
 * @property {string} dateOfBirth
 * @property {'Male' | 'Female' | 'Other'} gender
 * @property {string | null} bloodGroup
 * @property {string | null} photoFileId
 * @property {string | null} contactPhone
 * @property {string | null} residentialAddress
 * @property {string} emergencyContactName
 * @property {string} emergencyContactPhone
 * @property {'ACTIVE' | 'INACTIVE' | 'ALUMNI' | 'LEFT'} lifecycleStatus
 * @property {string} admissionDate
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {string | null} [updatedBy]
 * @property {string} [updatedByLabel]
 * @property {EnrollmentDto[]} enrollments
 * @property {StudentGuardianDto[]} [guardians]
 */

/**
 * Project an enrollment domain record into its API DTO.
 *
 * @param {Record<string, any> | null} enrollment
 * @returns {EnrollmentDto | null}
 */
export function toEnrollmentDto(enrollment) {
  if (!enrollment) return null;
  return {
    id: enrollment.id,
    ...(enrollment.studentId !== undefined ? { studentId: enrollment.studentId } : {}),
    academicSessionId: enrollment.academicSessionId,
    classId: enrollment.classId,
    rollNumber: enrollment.rollNumber ?? null,
    enrollmentStatus: enrollment.enrollmentStatus,
    startDate: enrollment.startDate,
    endDate: enrollment.endDate ?? null,
    createdAt: enrollment.createdAt,
  };
}

/**
 * Project a student list item into its API DTO (never exposes `updatedBy` / `updatedByLabel`).
 *
 * @param {Record<string, any> | null} student
 * @returns {StudentListItemDto | null}
 */
export function toStudentListItemDto(student) {
  if (!student) return null;
  return {
    id: student.id,
    userId: student.userId ?? null,
    admissionNumber: student.admissionNumber,
    fullName: student.fullName,
    dateOfBirth: student.dateOfBirth,
    gender: student.gender,
    bloodGroup: student.bloodGroup ?? null,
    photoFileId: student.photoFileId ?? null,
    contactPhone: student.contactPhone ?? null,
    residentialAddress: student.residentialAddress ?? null,
    emergencyContactName: student.emergencyContactName,
    emergencyContactPhone: student.emergencyContactPhone,
    lifecycleStatus: student.lifecycleStatus,
    admissionDate: student.admissionDate,
    createdAt: student.createdAt,
    updatedAt: student.updatedAt,
    classId: student.classId ?? null,
    rollNumber: student.rollNumber ?? null,
  };
}

/**
 * Project a detailed student record with role-scoped PII controls:
 * - Admin (`isAdmin: true`): preserves `updatedBy`, `updatedByLabel`, `enrollments`, and all `guardians`.
 * - Non-admin (`STUDENT`/`PARENT`): strips `updatedBy`, `updatedByLabel`, and `guardians` (including `PENDING` links/phones).
 *
 * @param {Record<string, any> | null} student
 * @param {{ isAdmin?: boolean }} [options]
 * @returns {StudentDetailDto | null}
 */
export function toStudentDetailDto(student, options = {}) {
  if (!student) return null;
  const isAdmin = Boolean(options.isAdmin);

  const base = {
    id: student.id,
    userId: student.userId ?? null,
    admissionNumber: student.admissionNumber,
    fullName: student.fullName,
    dateOfBirth: student.dateOfBirth,
    gender: student.gender,
    bloodGroup: student.bloodGroup ?? null,
    photoFileId: student.photoFileId ?? null,
    contactPhone: student.contactPhone ?? null,
    residentialAddress: student.residentialAddress ?? null,
    emergencyContactName: student.emergencyContactName,
    emergencyContactPhone: student.emergencyContactPhone,
    lifecycleStatus: student.lifecycleStatus,
    admissionDate: student.admissionDate,
    createdAt: student.createdAt,
    updatedAt: student.updatedAt,
    enrollments: Array.isArray(student.enrollments)
      ? student.enrollments.map(toEnrollmentDto)
      : [],
  };

  if (!isAdmin) {
    return base;
  }

  return {
    ...base,
    updatedBy: student.updatedBy ?? null,
    ...(student.updatedByLabel ? { updatedByLabel: student.updatedByLabel } : {}),
    guardians: Array.isArray(student.guardians)
      ? student.guardians.map((g) => ({
          linkId: g.linkId,
          parentProfileId: g.parentProfileId,
          fullName: g.fullName,
          phoneNormalized: g.phoneNormalized,
          relationshipType: g.relationshipType,
          isPrimary: Boolean(g.isPrimary),
          verificationStatus: g.verificationStatus,
        }))
      : [],
  };
}
