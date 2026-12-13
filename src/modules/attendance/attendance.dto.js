/**
 * Role-scoped Data Transfer Objects (DTOs) for the Attendance module.
 */

/**
 * @typedef {object} DailyRegisterDto
 * @property {string} id
 * @property {string} academicSessionId
 * @property {string} classId
 * @property {string} attendanceDate
 * @property {string | null} markedByTeacherId
 * @property {boolean} isLocked
 * @property {string} createdAt
 */

/**
 * @typedef {object} DailyAttendanceRecordDto
 * @property {string} id
 * @property {string} attendanceDayId
 * @property {string} enrollmentId
 * @property {string} status
 * @property {string | null} remarks
 * @property {string} createdAt
 */

/**
 * @typedef {DailyRegisterDto & { records: DailyAttendanceRecordDto[] }} DailyRegisterDetailDto
 */

/**
 * @typedef {object} PeriodRegisterDto
 * @property {string} id
 * @property {string} academicSessionId
 * @property {string} classId
 * @property {string} subjectId
 * @property {string} attendanceDate
 * @property {number} periodNumber
 * @property {string | null} markedByTeacherId
 * @property {boolean} isLocked
 * @property {string} createdAt
 */

/**
 * @typedef {object} PeriodAttendanceRecordDto
 * @property {string} id
 * @property {string} registerId
 * @property {string} enrollmentId
 * @property {string} status
 * @property {string | null} remarks
 * @property {string} createdAt
 */

/**
 * @typedef {PeriodRegisterDto & { records: PeriodAttendanceRecordDto[] }} PeriodRegisterDetailDto
 */

/**
 * @typedef {object} AttendanceCorrectionDto
 * @property {string} id
 * @property {'DAILY' | 'PERIOD'} registerType
 * @property {string} registerId
 * @property {string} recordId
 * @property {string} enrollmentId
 * @property {string} previousStatus
 * @property {string} newStatus
 * @property {string} reason
 * @property {string} correctedByUserId
 * @property {string | null} requestId
 * @property {string} createdAt
 */

/**
 * @typedef {object} StudentAttendanceRecordDto
 * @property {string} id
 * @property {'DAILY' | 'PERIOD'} registerType
 * @property {string} registerId
 * @property {string} enrollmentId
 * @property {string} academicSessionId
 * @property {string} classId
 * @property {string} [subjectId]
 * @property {string} attendanceDate
 * @property {number} [periodNumber]
 * @property {string} status
 * @property {string | null} remarks
 * @property {boolean} isLocked
 * @property {string} createdAt
 */

/**
 * @typedef {object} AttendanceSummaryDto
 * @property {string} enrollmentId
 * @property {number} totalRecords
 * @property {number} presentCount
 * @property {number} absentCount
 * @property {number} lateCount
 * @property {number} leaveCount
 * @property {number} attendancePercentage
 */

/**
 * @typedef {object} TeacherAttendanceRecordDto
 * @property {string} id
 * @property {string} teacherProfileId
 * @property {string} attendanceDate
 * @property {string} status
 * @property {string | null} remarks
 * @property {string | null} markedByUserId
 * @property {string} createdAt
 * @property {string} updatedAt
 */

/**
 * @param {Record<string, any> | null} register
 * @returns {DailyRegisterDto | null}
 */
export function toDailyRegisterDto(register) {
  if (!register) return null;
  return {
    id: register.id,
    academicSessionId: register.academicSessionId,
    classId: register.classId,
    attendanceDate: register.attendanceDate,
    markedByTeacherId: register.markedByTeacherId ?? null,
    isLocked: Boolean(register.isLocked),
    createdAt: register.createdAt,
  };
}

/**
 * @param {Record<string, any> | null} record
 * @returns {DailyAttendanceRecordDto | null}
 */
export function toDailyAttendanceRecordDto(record) {
  if (!record) return null;
  return {
    id: record.id,
    attendanceDayId: record.attendanceDayId,
    enrollmentId: record.enrollmentId,
    status: record.status,
    remarks: record.remarks ?? null,
    createdAt: record.createdAt,
  };
}

/**
 * @param {Record<string, any> | null} register
 * @param {Array<Record<string, any>>} records
 * @returns {DailyRegisterDetailDto | null}
 */
export function toDailyRegisterDetailDto(register, records = []) {
  if (!register) return null;
  return {
    ...toDailyRegisterDto(register),
    records: records.map(toDailyAttendanceRecordDto),
  };
}

/**
 * @param {Record<string, any> | null} register
 * @returns {PeriodRegisterDto | null}
 */
export function toPeriodRegisterDto(register) {
  if (!register) return null;
  return {
    id: register.id,
    academicSessionId: register.academicSessionId,
    classId: register.classId,
    subjectId: register.subjectId,
    attendanceDate: register.attendanceDate,
    periodNumber: Number(register.periodNumber),
    markedByTeacherId: register.markedByTeacherId ?? null,
    isLocked: Boolean(register.isLocked),
    createdAt: register.createdAt,
  };
}

/**
 * @param {Record<string, any> | null} record
 * @returns {PeriodAttendanceRecordDto | null}
 */
export function toPeriodAttendanceRecordDto(record) {
  if (!record) return null;
  return {
    id: record.id,
    registerId: record.registerId,
    enrollmentId: record.enrollmentId,
    status: record.status,
    remarks: record.remarks ?? null,
    createdAt: record.createdAt,
  };
}

/**
 * @param {Record<string, any> | null} register
 * @param {Array<Record<string, any>>} records
 * @returns {PeriodRegisterDetailDto | null}
 */
export function toPeriodRegisterDetailDto(register, records = []) {
  if (!register) return null;
  return {
    ...toPeriodRegisterDto(register),
    records: records.map(toPeriodAttendanceRecordDto),
  };
}

/**
 * @param {Record<string, any> | null} correction
 * @returns {AttendanceCorrectionDto | null}
 */
export function toAttendanceCorrectionDto(correction) {
  if (!correction) return null;
  return {
    id: correction.id,
    registerType: correction.registerType,
    registerId: correction.registerId,
    recordId: correction.recordId,
    enrollmentId: correction.enrollmentId,
    previousStatus: correction.previousStatus,
    newStatus: correction.newStatus,
    reason: correction.reason,
    correctedByUserId: correction.correctedByUserId,
    requestId: correction.requestId ?? null,
    createdAt: correction.createdAt,
  };
}

/**
 * @param {Record<string, any> | null} record
 * @returns {StudentAttendanceRecordDto | null}
 */
export function toStudentAttendanceRecordDto(record) {
  if (!record) return null;
  const base = {
    id: record.id,
    registerType: record.registerType,
    registerId: record.registerId,
    enrollmentId: record.enrollmentId,
    academicSessionId: record.academicSessionId,
    classId: record.classId,
    attendanceDate: record.attendanceDate,
    status: record.status,
    remarks: record.remarks ?? null,
    isLocked: Boolean(record.isLocked),
    createdAt: record.createdAt,
  };
  if (record.registerType === 'PERIOD') {
    return {
      ...base,
      subjectId: record.subjectId,
      periodNumber: record.periodNumber,
    };
  }
  return base;
}

/**
 * @param {Record<string, any> | null} summary
 * @returns {AttendanceSummaryDto | null}
 */
export function toAttendanceSummaryDto(summary) {
  if (!summary) return null;
  return {
    enrollmentId: summary.enrollmentId,
    totalRecords: Number(summary.totalRecords ?? 0),
    presentCount: Number(summary.presentCount ?? 0),
    absentCount: Number(summary.absentCount ?? 0),
    lateCount: Number(summary.lateCount ?? 0),
    leaveCount: Number(summary.leaveCount ?? 0),
    attendancePercentage: Number(summary.attendancePercentage ?? 0),
  };
}

/**
 * @param {Record<string, any> | null} record
 * @returns {TeacherAttendanceRecordDto | null}
 */
export function toTeacherAttendanceRecordDto(record) {
  if (!record) return null;
  return {
    id: record.id,
    teacherProfileId: record.teacherProfileId,
    attendanceDate: record.attendanceDate,
    status: record.status,
    remarks: record.remarks ?? null,
    markedByUserId: record.markedByUserId ?? null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
