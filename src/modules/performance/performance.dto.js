/**
 * Role-scoped Data Transfer Object (DTO) mappers for the Performance & Examinations domain.
 * Projections preserve all existing JSON API field contracts while stripping internal audit/staff IDs
 * from student/parent payloads where appropriate.
 */

/**
 * @typedef {Object} ExaminationDto
 * @property {string} id
 * @property {string} academicSessionId
 * @property {string | null} classId
 * @property {string} name
 * @property {'UNIT_TEST' | 'MONTHLY_TEST' | 'HALF_YEARLY' | 'FINAL'} examType
 * @property {string} startDate
 * @property {string} endDate
 * @property {boolean} isPublished
 * @property {string | null} [createdByUserId]
 * @property {string} createdAt
 */

/**
 * @typedef {Object} ExamSubjectDto
 * @property {string} id
 * @property {string} examinationId
 * @property {string} classId
 * @property {string} subjectId
 * @property {string} examDate
 * @property {number} maxMarks
 * @property {number} passingMarks
 */

/**
 * @typedef {Object} ExamMarkDto
 * @property {string} id
 * @property {string} examSubjectId
 * @property {string} enrollmentId
 * @property {number | null} marksObtained
 * @property {boolean} isAbsent
 * @property {string | null} remarks
 * @property {string | null} [enteredByTeacherId]
 * @property {string} createdAt
 */

/**
 * @typedef {Object} PerformanceRecordDto
 * @property {string} id
 * @property {string} enrollmentId
 * @property {string} [teacherProfileId]
 * @property {string | null} subjectId
 * @property {string} evaluationDate
 * @property {'CLASS_TEST' | 'HOMEWORK' | 'CLASSWORK' | 'GENERAL'} category
 * @property {number | null} marksObtained
 * @property {number | null} maxMarks
 * @property {string} remarks
 * @property {string} createdAt
 * @property {string | null} [studentId]
 * @property {string | null} [studentName]
 * @property {string | null} [rollNumber]
 * @property {string | null} [classId]
 * @property {string | null} [subjectName]
 * @property {string | null} [teacherName]
 */

/**
 * @typedef {Object} GradingScaleDto
 * @property {string} id
 * @property {string | null} academicSessionId
 * @property {string} name
 * @property {string} gradeLabel
 * @property {number} minPercentage
 * @property {number} maxPercentage
 * @property {number | null} gradePoint
 * @property {boolean} isPassing
 * @property {string} effectiveFrom
 * @property {boolean} isActive
 * @property {string} createdAt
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
 * Project an examination entity, exposing `createdByUserId` to staff/admin callers only.
 *
 * @param {Record<string, any>} exam
 * @param {{ roles?: string[], activeRole?: string | null } | string[]} [sessionOrRoles]
 * @returns {ExaminationDto}
 */
export function toExaminationDto(exam, sessionOrRoles) {
  const base = {
    id: exam.id,
    academicSessionId: exam.academicSessionId,
    classId: exam.classId ?? null,
    name: exam.name,
    examType: exam.examType,
    startDate: exam.startDate,
    endDate: exam.endDate,
    isPublished: Boolean(exam.isPublished),
    createdAt: exam.createdAt,
  };
  if (isStaffRole(sessionOrRoles)) {
    return {
      ...base,
      createdByUserId: exam.createdByUserId ?? null,
    };
  }
  return base;
}

/**
 * Project an exam subject entity.
 *
 * @param {Record<string, any>} subject
 * @returns {ExamSubjectDto}
 */
export function toExamSubjectDto(subject) {
  return {
    id: subject.id,
    examinationId: subject.examinationId,
    classId: subject.classId,
    subjectId: subject.subjectId,
    examDate: subject.examDate,
    maxMarks: Number(subject.maxMarks),
    passingMarks: Number(subject.passingMarks),
  };
}

/**
 * Project an exam mark entity scoped to staff vs non-staff callers.
 *
 * @param {Record<string, any>} mark
 * @param {{ roles?: string[], activeRole?: string | null } | string[]} [sessionOrRoles]
 * @returns {ExamMarkDto}
 */
export function toExamMarkDto(mark, sessionOrRoles) {
  const base = {
    id: mark.id,
    examSubjectId: mark.examSubjectId,
    enrollmentId: mark.enrollmentId,
    marksObtained:
      mark.marksObtained === null || mark.marksObtained === undefined
        ? null
        : Number(mark.marksObtained),
    isAbsent: Boolean(mark.isAbsent),
    remarks: mark.remarks ?? null,
    createdAt: mark.createdAt,
  };
  if (isStaffRole(sessionOrRoles)) {
    return {
      ...base,
      enteredByTeacherId: mark.enteredByTeacherId ?? null,
    };
  }
  return base;
}

/**
 * Project a daily performance record with optional teacherProfileId restricted to staff.
 *
 * @param {Record<string, any>} record
 * @param {{ roles?: string[], activeRole?: string | null } | string[]} [sessionOrRoles]
 * @returns {PerformanceRecordDto}
 */
export function toPerformanceRecordDto(record, sessionOrRoles) {
  const base = {
    id: record.id,
    enrollmentId: record.enrollmentId,
    subjectId: record.subjectId ?? null,
    evaluationDate: record.evaluationDate,
    category: record.category,
    marksObtained:
      record.marksObtained === null || record.marksObtained === undefined
        ? null
        : Number(record.marksObtained),
    maxMarks:
      record.maxMarks === null || record.maxMarks === undefined
        ? null
        : Number(record.maxMarks),
    remarks: record.remarks,
    createdAt: record.createdAt,
    studentId: record.studentId ?? null,
    studentName: record.studentName ?? null,
    rollNumber: record.rollNumber ?? null,
    classId: record.classId ?? null,
    subjectName: record.subjectName ?? null,
    teacherName: record.teacherName ?? null,
  };

  if (isStaffRole(sessionOrRoles)) {
    return {
      ...base,
      teacherProfileId: record.teacherProfileId,
    };
  }
  return base;
}

/**
 * Project a grading scale entry.
 *
 * @param {Record<string, any>} scale
 * @returns {GradingScaleDto}
 */
export function toGradingScaleDto(scale) {
  return {
    id: scale.id,
    academicSessionId: scale.academicSessionId ?? null,
    name: scale.name,
    gradeLabel: scale.gradeLabel,
    minPercentage: Number(scale.minPercentage),
    maxPercentage: Number(scale.maxPercentage),
    gradePoint:
      scale.gradePoint === null || scale.gradePoint === undefined
        ? null
        : Number(scale.gradePoint),
    isPassing: Boolean(scale.isPassing),
    effectiveFrom: scale.effectiveFrom,
    isActive: Boolean(scale.isActive),
    createdAt: scale.createdAt,
  };
}

/**
 * Project student exam results payload.
 *
 * @param {{ studentId: string, results: Array<Record<string, any>> }} payload
 * @param {{ roles?: string[], activeRole?: string | null } | string[]} [sessionOrRoles]
 * @returns {{ studentId: string, results: Array<Record<string, any>> }}
 */
export function toStudentExamResultsDto(payload, sessionOrRoles) {
  return {
    studentId: payload.studentId,
    results: (payload.results || []).map((entry) => ({
      ...entry,
      examination: toExaminationDto(entry.examination, sessionOrRoles),
    })),
  };
}

/**
 * Project class-wide exam results payload.
 *
 * @param {Record<string, any>} payload
 * @param {{ roles?: string[], activeRole?: string | null } | string[]} [sessionOrRoles]
 * @returns {Record<string, any>}
 */
export function toClassExamResultsDto(payload, sessionOrRoles) {
  return {
    examination: toExaminationDto(payload.examination, sessionOrRoles),
    examSubjects: (payload.examSubjects || []).map(toExamSubjectDto),
    results: payload.results || [],
    pagination: payload.pagination,
  };
}
