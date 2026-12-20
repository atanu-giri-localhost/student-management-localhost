import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { nowIso } from '@/lib/dates/format';
import {
  toRosterStudentDto,
  toTeacherAssignmentDto,
  toTeacherDetailDto,
  toTeacherProfileDto,
} from '@/modules/teachers/teachers.dto';
import {
  deleteTeacherAssignmentById,
  findActiveAcademicSessionId,
  findActiveTeacherAssignmentsForSession,
  findTeacherAssignmentById,
  findTeacherById,
  hasAnyActiveTeacherClassAssignment,
  insertTeacherAssignment,
  insertTeacherProfile,
  listActiveClassRosterPaginated,
  listTeacherAssignmentsPaginated,
  listTeachersPaginated,
  updateTeacherProfile,
  validateAssignmentReferencesExist,
} from '@/modules/teachers/teachers.repository';

export class TeachersServiceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} status
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'TeachersServiceError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Derive a field-specific conflict message from a SQLite UNIQUE constraint error.
 *
 * @param {unknown} error
 * @returns {string}
 */
function resolveTeacherUniqueConflictMessage(error) {
  const message = String(error?.message || '').toLowerCase();
  if (message.includes('employee_code')) {
    return 'A teacher with this employee code already exists.';
  }
  if (message.includes('user_id')) {
    return 'A teacher profile is already linked to this user.';
  }
  return 'A teacher profile with this employee code or linked user already exists.';
}

async function resolveActiveTeacherUserId(workerEnv, { userId, loginPhone }) {
  const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);

  if (userId) {
    const userRow = await dbIdentity
      .prepare('SELECT id, phone_normalized, is_active FROM users WHERE id = ? LIMIT 1')
      .bind(userId)
      .first();

    if (!userRow || userRow.is_active !== 1) {
      throw new TeachersServiceError(
        'VALIDATION_ERROR',
        'Referenced user account does not exist or is inactive.',
        400
      );
    }
    if (loginPhone && userRow.phone_normalized !== loginPhone) {
      throw new TeachersServiceError(
        'VALIDATION_ERROR',
        'Provided userId and loginPhone belong to different user accounts.',
        400
      );
    }
    return userRow.id;
  }

  if (loginPhone) {
    const userRow = await dbIdentity
      .prepare('SELECT id, is_active FROM users WHERE phone_normalized = ? LIMIT 1')
      .bind(loginPhone)
      .first();

    if (!userRow || userRow.is_active !== 1) {
      throw new TeachersServiceError(
        'VALIDATION_ERROR',
        'No active user account exists for the specified login phone.',
        400
      );
    }
    return userRow.id;
  }

  throw new TeachersServiceError(
    'VALIDATION_ERROR',
    'Either userId or loginPhone is required to link a teacher profile.',
    400
  );
}

async function assertPhotoFileExists(workerEnv, photoFileId, teacherId = null) {
  if (!photoFileId) return;
  const dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  const fileRow = await dbStudents
    .prepare(
      'SELECT id, category, owner_entity_type, owner_entity_id FROM file_objects WHERE id = ? LIMIT 1'
    )
    .bind(photoFileId)
    .first();

  if (!fileRow) {
    throw new TeachersServiceError('VALIDATION_ERROR', 'Referenced photo file does not exist.', 400);
  }
  if (fileRow.category !== 'TEACHER_PHOTO') {
    throw new TeachersServiceError(
      'VALIDATION_ERROR',
      'Teacher photo must reference a file uploaded with category TEACHER_PHOTO.',
      400
    );
  }
  if (fileRow.owner_entity_type && fileRow.owner_entity_type !== 'TEACHER') {
    throw new TeachersServiceError(
      'VALIDATION_ERROR',
      'Teacher photo file cannot belong to a different entity type.',
      400
    );
  }
  if (
    fileRow.owner_entity_type === 'TEACHER' &&
    fileRow.owner_entity_id &&
    (!teacherId || fileRow.owner_entity_id !== teacherId)
  ) {
    throw new TeachersServiceError(
      'VALIDATION_ERROR',
      'Teacher photo file belongs to another teacher.',
      400
    );
  }
}

/**
 * List teacher profiles with bounded pagination and filters.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbAcademics
 * @param {{ page: number, pageSize: number, search?: string, employmentStatus?: string }} query
 */
export async function listTeachersService(dbAcademics, query) {
  const result = await listTeachersPaginated(dbAcademics, {
    search: query.search,
    employmentStatus: query.employmentStatus,
    qualification: query.qualification,
    specialization: query.specialization,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  return {
    total: result.total,
    teachers: result.teachers.map(toTeacherProfileDto),
  };
}

/**
 * Create a new `teacher_profiles` record in `DB_ACADEMICS` with cross-D1 validation
 * (`DB_IDENTITY.users` and `DB_STUDENTS.file_objects`).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbAcademics
 * @param {Record<string, unknown>} workerEnv
 * @param {{ userId: string }} _actorSession
 * @param {Record<string, unknown>} input
 */
export async function createTeacherService(dbAcademics, workerEnv, _actorSession, input) {
  const resolvedUserId = await resolveActiveTeacherUserId(workerEnv, {
    userId: input.userId,
    loginPhone: input.loginPhone,
  });
  await assertPhotoFileExists(workerEnv, input.photoFileId);

  const timestamp = nowIso();
  const teacherId = crypto.randomUUID();
  const employmentStatus = input.employmentStatus ?? 'ACTIVE';

  try {
    await insertTeacherProfile(dbAcademics, {
      id: teacherId,
      userId: resolvedUserId,
      employeeCode: input.employeeCode,
      fullName: input.fullName,
      qualification: input.qualification ?? null,
      specialization: input.specialization ?? null,
      joiningDate: input.joiningDate,
      employmentStatus,
      photoFileId: input.photoFileId ?? null,
      createdAt: timestamp,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      throw new TeachersServiceError(
        'CONFLICT',
        resolveTeacherUniqueConflictMessage(error),
        409
      );
    }
    throw error;
  }

  const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
  await dbIdentity
    .prepare(
      `INSERT OR IGNORE INTO user_roles (id, user_id, role_id)
       SELECT ?, ?, r.id FROM roles r WHERE r.name = 'TEACHER'`
    )
    .bind(crypto.randomUUID(), resolvedUserId)
    .run();

  return toTeacherDetailDto(await findTeacherById(dbAcademics, teacherId));
}

/**
 * Retrieve a single teacher profile by ID along with its assignments.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbAcademics
 * @param {string} teacherId
 */
export async function getTeacherByIdService(dbAcademics, teacherId) {
  const teacher = await findTeacherById(dbAcademics, teacherId);
  if (!teacher) {
    throw new TeachersServiceError('NOT_FOUND', 'Teacher profile not found.', 404);
  }
  return toTeacherDetailDto(teacher);
}

/**
 * Update a `teacher_profiles` record in `DB_ACADEMICS`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbAcademics
 * @param {Record<string, unknown>} workerEnv
 * @param {{ userId: string }} _actorSession
 * @param {string} teacherId
 * @param {Record<string, unknown>} input
 */
export async function updateTeacherService(
  dbAcademics,
  workerEnv,
  _actorSession,
  teacherId,
  input
) {
  const existing = await findTeacherById(dbAcademics, teacherId);
  if (!existing) {
    throw new TeachersServiceError('NOT_FOUND', 'Teacher profile not found.', 404);
  }

  if (input.photoFileId) {
    await assertPhotoFileExists(workerEnv, input.photoFileId, teacherId);
  }

  try {
    await updateTeacherProfile(dbAcademics, teacherId, input);
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      throw new TeachersServiceError(
        'CONFLICT',
        resolveTeacherUniqueConflictMessage(error),
        409
      );
    }
    throw error;
  }

  return toTeacherDetailDto(await findTeacherById(dbAcademics, teacherId));
}

/**
 * List `teacher_assignments` with bounded pagination and filters.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbAcademics
 * @param {{
 *   page: number,
 *   pageSize: number,
 *   teacherProfileId?: string,
 *   academicSessionId?: string,
 *   classId?: string,
 *   subjectId?: string,
 *   responsibilityCategory?: string,
 * }} query
 */
export async function listTeacherAssignmentsService(dbAcademics, query) {
  const result = await listTeacherAssignmentsPaginated(dbAcademics, {
    teacherProfileId: query.teacherProfileId,
    academicSessionId: query.academicSessionId,
    classId: query.classId,
    subjectId: query.subjectId,
    responsibilityCategory: query.responsibilityCategory,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  return {
    total: result.total,
    assignments: result.assignments.map(toTeacherAssignmentDto),
  };
}

/**
 * Return the active session-scoped assignments for the authenticated teacher.
 * Defaults to the active academic session when none is supplied.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbAcademics
 * @param {{ profiles?: { teacherProfileId?: string | null } }} session
 * @param {string} [academicSessionId]
 */
export async function getMyTeacherAssignmentsService(dbAcademics, session, academicSessionId) {
  const teacherProfileId = session?.profiles?.teacherProfileId;
  if (!teacherProfileId) {
    throw new TeachersServiceError('FORBIDDEN', 'No teacher profile is linked to this account.', 403);
  }

  const resolvedSessionId = academicSessionId || (await findActiveAcademicSessionId(dbAcademics));
  if (!resolvedSessionId) {
    return [];
  }

  const assignments = await findActiveTeacherAssignmentsForSession(
    dbAcademics,
    teacherProfileId,
    resolvedSessionId
  );
  return assignments.map(toTeacherAssignmentDto);
}

/**
 * Create a new `teacher_assignments` record after validating all `DB_ACADEMICS` references.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbAcademics
 * @param {Record<string, unknown>} _workerEnv
 * @param {{ userId: string }} _actorSession
 * @param {{
 *   teacherProfileId: string,
 *   academicSessionId: string,
 *   classId: string,
 *   subjectId: string,
 *   responsibilityCategory: string,
 * }} input
 */
export async function createTeacherAssignmentService(
  dbAcademics,
  _workerEnv,
  _actorSession,
  input
) {
  const refs = await validateAssignmentReferencesExist(dbAcademics, input);
  if (!refs.teacher) {
    throw new TeachersServiceError('VALIDATION_ERROR', 'Referenced teacher profile does not exist.', 400);
  }
  if (refs.teacher.employment_status !== 'ACTIVE') {
    throw new TeachersServiceError(
      'VALIDATION_ERROR',
      'Cannot assign classes to a non-active teacher profile.',
      400
    );
  }
  if (!refs.academicSession) {
    throw new TeachersServiceError('VALIDATION_ERROR', 'Referenced academic session does not exist.', 400);
  }
  if (!refs.classRow) {
    throw new TeachersServiceError('VALIDATION_ERROR', 'Referenced class does not exist.', 400);
  }
  if (!refs.subject) {
    throw new TeachersServiceError('VALIDATION_ERROR', 'Referenced subject does not exist.', 400);
  }
  if (!refs.classSubject) {
    throw new TeachersServiceError(
      'VALIDATION_ERROR',
      'Subject is not mapped to this class and academic session.',
      400
    );
  }

  const timestamp = nowIso();
  const assignmentId = crypto.randomUUID();

  try {
    await insertTeacherAssignment(dbAcademics, {
      id: assignmentId,
      teacherProfileId: input.teacherProfileId,
      academicSessionId: input.academicSessionId,
      classId: input.classId,
      subjectId: input.subjectId,
      responsibilityCategory: input.responsibilityCategory,
      createdAt: timestamp,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      throw new TeachersServiceError(
        'CONFLICT',
        'This teacher assignment already exists for the specified session, class, subject, and role.',
        409
      );
    }
    throw error;
  }

  return toTeacherAssignmentDto(await findTeacherAssignmentById(dbAcademics, assignmentId));
}

/**
 * Delete a `teacher_assignments` record by ID.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbAcademics
 * @param {Record<string, unknown>} _workerEnv
 * @param {{ userId: string }} _actorSession
 * @param {string} assignmentId
 */
export async function deleteTeacherAssignmentService(
  dbAcademics,
  _workerEnv,
  _actorSession,
  assignmentId
) {
  const existing = await findTeacherAssignmentById(dbAcademics, assignmentId);
  if (!existing) {
    throw new TeachersServiceError('NOT_FOUND', 'Teacher assignment not found.', 404);
  }

  await deleteTeacherAssignmentById(dbAcademics, assignmentId);

  return { deleted: true, id: assignmentId };
}

/**
 * Return the narrowly scoped active class roster for an assigned teacher.
 * Verifies the teacher's active assignment in `DB_ACADEMICS` before querying `DB_STUDENTS`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbAcademics
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {{ roles: string[], profiles?: { teacherProfileId?: string | null } }} session
 * @param {{ classId: string, academicSessionId?: string, page: number, pageSize: number }} params
 */
export async function getTeacherClassRosterService(
  dbAcademics,
  dbStudents,
  session,
  { classId, academicSessionId, page, pageSize }
) {
  const teacherProfileId = session?.profiles?.teacherProfileId;
  if (!teacherProfileId) {
    throw new TeachersServiceError(
      'FORBIDDEN',
      'An active teacher profile is required to access a class roster.',
      403
    );
  }

  const targetSessionId = academicSessionId || (await findActiveAcademicSessionId(dbAcademics));
  if (!targetSessionId) {
    throw new TeachersServiceError(
      'VALIDATION_ERROR',
      'No active academic session found. Provide an academicSessionId.',
      400
    );
  }

  const assigned = await hasAnyActiveTeacherClassAssignment(
    dbAcademics,
    teacherProfileId,
    targetSessionId,
    classId
  );
  if (!assigned) {
    throw new TeachersServiceError(
      'FORBIDDEN',
      'You do not have an active assignment for this class in the selected academic session.',
      403
    );
  }

  const { total, roster } = await listActiveClassRosterPaginated(dbStudents, {
    academicSessionId: targetSessionId,
    classId,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });

  return {
    academicSessionId: targetSessionId,
    classId,
    roster: roster.map(toRosterStudentDto),
    total,
  };
}
