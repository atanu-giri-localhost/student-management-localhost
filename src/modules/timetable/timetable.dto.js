/**
 * Role-scoped Data Transfer Objects (DTOs) for the Timetable module.
 */

/**
 * @typedef {object} RoomDto
 * @property {string} id
 * @property {string} name
 * @property {string} code
 * @property {number | null} capacity
 * @property {string | null} floorOrBuilding
 * @property {boolean} isActive
 * @property {string} createdAt
 */

/**
 * @typedef {object} TimetableSlotDto
 * @property {string} id
 * @property {string} academicSessionId
 * @property {string} classId
 * @property {string} subjectId
 * @property {string} teacherProfileId
 * @property {string | null} roomId
 * @property {string | null} roomName
 * @property {number} dayOfWeek
 * @property {number} periodNumber
 * @property {string} startTime
 * @property {string} endTime
 * @property {string} createdAt
 */

/**
 * @typedef {object} HydratedTimetableSlotDto
 * @property {string} id
 * @property {string} academicSessionId
 * @property {string} classId
 * @property {string} subjectId
 * @property {string} teacherProfileId
 * @property {string | null} roomId
 * @property {string | null} roomName
 * @property {number} dayOfWeek
 * @property {number} periodNumber
 * @property {string} startTime
 * @property {string} endTime
 * @property {string} createdAt
 * @property {{ id: string, name: string, gradeLevel: number, section: string | null } | null} classInfo
 * @property {{ id: string, name: string, code: string } | null} subject
 * @property {{ id: string, fullName: string, employeeCode: string } | null} teacher
 */

/**
 * @typedef {object} AcademicCalendarEntryDto
 * @property {string} id
 * @property {string} academicSessionId
 * @property {string} calendarDate
 * @property {'WORKING' | 'HOLIDAY' | 'EXAM_DAY' | 'SPECIAL_EVENT'} dayType
 * @property {string} title
 * @property {string | null} notes
 * @property {string} createdAt
 */

/**
 * Project a room domain object into its public API DTO.
 *
 * @param {Record<string, any> | null} room
 * @returns {RoomDto | null}
 */
export function toRoomDto(room) {
  if (!room) return null;
  return {
    id: room.id,
    name: room.name,
    code: room.code,
    capacity: room.capacity ?? null,
    floorOrBuilding: room.floorOrBuilding ?? null,
    isActive: Boolean(room.isActive),
    createdAt: room.createdAt,
  };
}

/**
 * Project a timetable slot domain object into its public API DTO.
 *
 * @param {Record<string, any> | null} slot
 * @returns {TimetableSlotDto | null}
 */
export function toTimetableSlotDto(slot) {
  if (!slot) return null;
  return {
    id: slot.id,
    academicSessionId: slot.academicSessionId,
    classId: slot.classId,
    subjectId: slot.subjectId,
    teacherProfileId: slot.teacherProfileId,
    roomId: slot.roomId ?? null,
    roomName: slot.roomName ?? null,
    dayOfWeek: Number(slot.dayOfWeek),
    periodNumber: Number(slot.periodNumber),
    startTime: slot.startTime,
    endTime: slot.endTime,
    createdAt: slot.createdAt,
  };
}

/**
 * Project a hydrated timetable slot into its public API DTO.
 *
 * @param {Record<string, any> | null} slot
 * @returns {HydratedTimetableSlotDto | null}
 */
export function toHydratedTimetableSlotDto(slot) {
  if (!slot) return null;
  const base = toTimetableSlotDto(slot);
  return {
    ...base,
    classInfo: slot.classInfo ?? null,
    subject: slot.subject ?? null,
    teacher: slot.teacher ?? null,
  };
}

/**
 * Project an academic calendar entry into its public API DTO.
 *
 * @param {Record<string, any> | null} entry
 * @returns {AcademicCalendarEntryDto | null}
 */
export function toAcademicCalendarEntryDto(entry) {
  if (!entry) return null;
  return {
    id: entry.id,
    academicSessionId: entry.academicSessionId,
    calendarDate: entry.calendarDate,
    dayType: entry.dayType,
    title: entry.title,
    notes: entry.notes ?? null,
    createdAt: entry.createdAt,
  };
}
