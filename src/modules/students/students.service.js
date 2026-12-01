import { createAuditOutboxStatement } from '@/modules/audit/audit.service';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { nowIso } from '@/lib/dates/format';
import {
  bulkPromoteEnrollmentsBatch,
  createEnrollmentBatch,
  createStudentBatch,
  findEnrollmentById,
  findStudentById,
  listEnrollmentsPaginated,
  listStudentsPaginated,
  promoteEnrollmentBatch,
  updateStudentBatch,
} from '@/modules/students/students.repository';

export class StudentsServiceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} status
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'StudentsServiceError';
    this.code = code;
    this.status = status;
  }
}

/**
 * List students with bounded pagination and filters.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {{ page: number, pageSize: number, search?: string, lifecycleStatus?: string, gender?: string, bloodGroup?: string, classId?: string, academicSessionId?: string, rollNumber?: string }} query
 */
export async function listStudentsService(dbStudents, query) {
  return await listStudentsPaginated(dbStudents, {
    search: query.search,
    lifecycleStatus: query.lifecycleStatus,
    gender: query.gender,
    bloodGroup: query.bloodGroup,
    classId: query.classId,
    academicSessionId: query.academicSessionId,
    rollNumber: query.rollNumber,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
}

/**
 * Resolve an active `DB_IDENTITY.users` ID from optional `userId` and/or `loginPhone`.
 * Returns `null` when explicitly cleared (`null`) or omitted, or throws `400 VALIDATION_ERROR`.
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {{ userId?: string | null, loginPhone?: string | null }} input
 * @returns {Promise<string | null | undefined>}
 */
async function resolveStudentLinkedUserId(workerEnv, { userId, loginPhone }) {
  const hasUserId = userId !== undefined;
  const hasLoginPhone = loginPhone !== undefined;
  if (!hasUserId && !hasLoginPhone) {
    return undefined;
  }

  if (userId === null && !loginPhone) {
    return null;
  }
  if (!userId && loginPhone === null) {
    return null;
  }

  const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);

  if (userId) {
    const userRow = await dbIdentity
      .prepare('SELECT id, phone_normalized, is_active FROM users WHERE id = ? LIMIT 1')
      .bind(userId)
      .first();
    if (!userRow || userRow.is_active !== 1) {
      throw new StudentsServiceError(
        'VALIDATION_ERROR',
        'Referenced user account does not exist or is inactive.',
        400
      );
    }
    if (loginPhone && userRow.phone_normalized !== loginPhone) {
      throw new StudentsServiceError(
        'VALIDATION_ERROR',
        'Provided userId and loginPhone belong to different user accounts.',
        400
      );
    }
    return userRow.id;
  }

  const userRow = await dbIdentity
    .prepare('SELECT id, is_active FROM users WHERE phone_normalized = ? LIMIT 1')
    .bind(loginPhone)
    .first();
  if (!userRow || userRow.is_active !== 1) {
    throw new StudentsServiceError(
      'VALIDATION_ERROR',
      'No active user account exists for the specified login phone.',
      400
    );
  }
  return userRow.id;
}

/**
 * Create a new student record in `DB_STUDENTS` with cross-D1 reference validation.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {Record<string, unknown>} workerEnv
 * @param {{ userId: string }} _actorSession
 * @param {Record<string, unknown>} input
 */
function studentAudit(db, actorSession, meta, action, entityType, entityId, newValues) {
  return createAuditOutboxStatement(db, {
    actorUserId: actorSession?.userId,
    action,
    entityType,
    entityId,
    newValues,
    ipAddress: meta?.clientIp,
    requestId: meta?.requestId,
  });
}

export async function createStudentService(dbStudents, workerEnv, actorSession, input, meta = {}) {
  let resolvedUserId = await resolveStudentLinkedUserId(workerEnv, {
    userId: input.userId,
    loginPhone: input.loginPhone,
  });

  if (input.photoFileId) {
    const fileRow = await dbStudents
      .prepare('SELECT id FROM file_objects WHERE id = ? LIMIT 1')
      .bind(input.photoFileId)
      .first();
    if (!fileRow) {
      throw new StudentsServiceError('VALIDATION_ERROR', 'Referenced photo file does not exist.', 400);
    }
  }

  if (resolvedUserId === undefined && input.autoCreateLogin) {
    const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
    const studentRole = await dbIdentity
      .prepare("SELECT id FROM roles WHERE name = 'STUDENT' LIMIT 1")
      .first();
    if (!studentRole?.id) {
      throw new StudentsServiceError('INTERNAL_ERROR', 'STUDENT role is not configured in DB_IDENTITY.', 500);
    }

    const newUserId = crypto.randomUUID();
    const randomSuffix = String(crypto.getRandomValues(new Uint32Array(1))[0]).padStart(10, '0');
    const syntheticPhone = `+99${Date.now().toString().slice(-6)}${randomSuffix.slice(0, 7)}`;
    const timestampNow = nowIso();

    await dbIdentity.batch([
      dbIdentity
        .prepare(
          `INSERT INTO users (id, phone_normalized, email, is_active, password_hash, created_at, updated_at)
           VALUES (?, ?, NULL, 1, NULL, ?, ?)`
        )
        .bind(newUserId, syntheticPhone, timestampNow, timestampNow),
      dbIdentity
        .prepare(
          `INSERT INTO user_roles (id, user_id, role_id, created_at)
           VALUES (?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), newUserId, studentRole.id, timestampNow),
      studentAudit(dbIdentity, actorSession, meta, 'CREATE', 'USER', newUserId, { roles: ['STUDENT'] }),
    ]);
    resolvedUserId = newUserId;
  }

  const timestamp = nowIso();
  const studentId = crypto.randomUUID();
  const studentFields = { ...input };
  delete studentFields.loginPhone;

  try {
    await createStudentBatch(dbStudents, {
      auditStatement: studentAudit(dbStudents, actorSession, meta, 'CREATE', 'STUDENT', studentId,
        { userId: resolvedUserId ?? null }),
      student: {
        id: studentId,
        ...studentFields,
        userId: resolvedUserId ?? null,
        lifecycleStatus: input.lifecycleStatus ?? 'ACTIVE',
        createdAt: timestamp,
        updatedAt: timestamp,
        updatedBy: actorSession?.userId ?? null,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      throw new StudentsServiceError(
        'CONFLICT',
        'A student with this admission number or linked user already exists.',
        409
      );
    }
    throw error;
  }

  return await findStudentById(dbStudents, studentId);
}

/**
 * Retrieve a single student by ID.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {string} studentId
 */
export async function getStudentByIdService(dbStudents, studentId) {
  const student = await findStudentById(dbStudents, studentId);
  if (!student) {
    throw new StudentsServiceError('NOT_FOUND', 'Student not found.', 404);
  }
  return student;
}

/**
 * Update student profile fields atomically in `DB_STUDENTS`.
 */
export async function updateStudentService(dbStudents, actorSession, studentId, input, meta) {
  const existing = await findStudentById(dbStudents, studentId);
  if (!existing) {
    throw new StudentsServiceError('NOT_FOUND', 'Student not found.', 404);
  }

  if (input.photoFileId) {
    const fileRow = await dbStudents
      .prepare('SELECT id FROM file_objects WHERE id = ? LIMIT 1')
      .bind(input.photoFileId)
      .first();
    if (!fileRow) {
      throw new StudentsServiceError('VALIDATION_ERROR', 'Referenced photo file does not exist.', 400);
    }
  }

  const { loginPhone, userId, ...restInput } = input;
  const updateFields = { ...restInput };
  if (userId !== undefined || loginPhone !== undefined) {
    const resolvedUserId = await resolveStudentLinkedUserId(meta?.workerEnv ?? {}, {
      userId,
      loginPhone,
    });
    updateFields.userId = resolvedUserId ?? null;
  }

  const timestamp = nowIso();

  try {
    await updateStudentBatch(dbStudents, {
      studentId,
      fields: updateFields,
      auditStatement: studentAudit(dbStudents, actorSession, meta, 'UPDATE', 'STUDENT', studentId,
        { changedFields: Object.keys(updateFields) }),
      nowIso: timestamp,
      actorUserId: actorSession?.userId ?? null,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      throw new StudentsServiceError(
        'CONFLICT',
        'A student linked to this user account already exists.',
        409
      );
    }
    throw error;
  }

  return await findStudentById(dbStudents, studentId);
}

/**
 * Update student lifecycle status (`ACTIVE`, `INACTIVE`, `ALUMNI`, `LEFT`) without deleting historical records.
 */
export async function updateStudentLifecycleService(
  dbStudents,
  actorSession,
  studentId,
  lifecycleStatus,
  meta
) {
  const existing = await findStudentById(dbStudents, studentId);
  if (!existing) {
    throw new StudentsServiceError('NOT_FOUND', 'Student not found.', 404);
  }

  const timestamp = nowIso();

  await updateStudentBatch(dbStudents, {
    studentId,
    fields: { lifecycleStatus },
    auditStatement: studentAudit(dbStudents, actorSession, meta, 'UPDATE', 'STUDENT', studentId,
      { lifecycleStatus }),
    nowIso: timestamp,
    actorUserId: actorSession?.userId ?? null,
  });

  return await findStudentById(dbStudents, studentId);
}

// ---------------------------------------------------------------------------
// Enrollments (session-scoped)
// ---------------------------------------------------------------------------

/**
 * List enrollments with bounded pagination and filters.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {{ page: number, pageSize: number, studentId?: string, academicSessionId?: string, classId?: string, enrollmentStatus?: string }} query
 */
export async function listEnrollmentsService(dbStudents, query) {
  return await listEnrollmentsPaginated(dbStudents, {
    studentId: query.studentId,
    academicSessionId: query.academicSessionId,
    classId: query.classId,
    enrollmentStatus: query.enrollmentStatus,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
}

/**
 * Validate that a student exists in `DB_STUDENTS` and that the academic session and
 * class exist in `DB_ACADEMICS` (cross-D1 soft references).
 */
async function assertEnrollmentReferences(dbStudents, workerEnv, { studentId, academicSessionId, classId }) {
  const student = await findStudentById(dbStudents, studentId);
  if (!student) {
    throw new StudentsServiceError('VALIDATION_ERROR', 'Referenced student does not exist.', 400);
  }

  const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);
  const [sessionRow, classRow] = await Promise.all([
    dbAcademics.prepare('SELECT id FROM academic_sessions WHERE id = ? LIMIT 1').bind(academicSessionId).first(),
    dbAcademics.prepare('SELECT id FROM classes WHERE id = ? LIMIT 1').bind(classId).first(),
  ]);
  if (!sessionRow) {
    throw new StudentsServiceError('VALIDATION_ERROR', 'Referenced academic session does not exist.', 400);
  }
  if (!classRow) {
    throw new StudentsServiceError('VALIDATION_ERROR', 'Referenced class does not exist.', 400);
  }
}

/**
 * Create a session-scoped enrollment for a student.
 */
export async function createEnrollmentService(dbStudents, workerEnv, actorSession, input, meta) {
  await assertEnrollmentReferences(dbStudents, workerEnv, input);

  const timestamp = nowIso();
  const enrollmentId = crypto.randomUUID();

  try {
    await createEnrollmentBatch(dbStudents, {
      auditStatement: studentAudit(dbStudents, actorSession, meta, 'CREATE', 'ENROLLMENT', enrollmentId,
        { studentId: input.studentId, academicSessionId: input.academicSessionId, classId: input.classId }),
      enrollment: {
        id: enrollmentId,
        ...input,
        enrollmentStatus: input.enrollmentStatus ?? 'ACTIVE',
        createdAt: timestamp,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      throw new StudentsServiceError(
        'CONFLICT',
        'This student is already enrolled in the selected academic session.',
        409
      );
    }
    throw error;
  }

  return await findEnrollmentById(dbStudents, enrollmentId);
}

/**
 * Promote a student from their current enrollment into a new academic session/class.
 * Closes the current enrollment (`PROMOTED`/`REPEATED`) and opens the new one atomically.
 */
export async function promoteEnrollmentService(dbStudents, workerEnv, actorSession, enrollmentId, input, meta) {
  const existing = await findEnrollmentById(dbStudents, enrollmentId);
  if (!existing) {
    throw new StudentsServiceError('NOT_FOUND', 'Enrollment not found.', 404);
  }

  await assertEnrollmentReferences(dbStudents, workerEnv, {
    studentId: existing.studentId,
    academicSessionId: input.academicSessionId,
    classId: input.classId,
  });

  const timestamp = nowIso();
  const newEnrollmentId = crypto.randomUUID();

  try {
    await promoteEnrollmentBatch(dbStudents, {
      enrollmentId,
      auditStatement: studentAudit(dbStudents, actorSession, meta, 'UPDATE', 'ENROLLMENT', enrollmentId,
        { newEnrollmentId, academicSessionId: input.academicSessionId, classId: input.classId }),
      closeStatus: input.newStatus === 'REPEATED' ? 'REPEATED' : 'PROMOTED',
      newEnrollment: {
        id: newEnrollmentId,
        studentId: existing.studentId,
        academicSessionId: input.academicSessionId,
        classId: input.classId,
        rollNumber: input.rollNumber ?? existing.rollNumber,
        enrollmentStatus: 'ACTIVE',
        startDate: input.startDate,
        endDate: null,
        createdAt: timestamp,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      throw new StudentsServiceError(
        'CONFLICT',
        'This student is already enrolled in the target academic session.',
        409
      );
    }
    throw error;
  }

  return await findEnrollmentById(dbStudents, newEnrollmentId);
}

/**
 * Bulk-upgrade (promote or repeat) a batch of active enrollments from a source
 * academic session into a target academic session with updated roll numbers.
 * Preserves all historical session data and leaves student login passwords untouched.
 */
export async function bulkPromoteEnrollmentsService(dbStudents, workerEnv, actorSession, input, meta) {
  const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);

  const [sourceSession, targetSession] = await Promise.all([
    dbAcademics.prepare('SELECT id, name FROM academic_sessions WHERE id = ? LIMIT 1').bind(input.sourceSessionId).first(),
    dbAcademics.prepare('SELECT id, name FROM academic_sessions WHERE id = ? LIMIT 1').bind(input.targetSessionId).first(),
  ]);

  if (!sourceSession) {
    throw new StudentsServiceError('NOT_FOUND', 'Source academic session not found.', 404);
  }
  if (!targetSession) {
    throw new StudentsServiceError('NOT_FOUND', 'Target academic session not found.', 404);
  }

  const uniqueClassIds = [...new Set(input.items.map((item) => item.targetClassId))];
  for (let i = 0; i < uniqueClassIds.length; i += 100) {
    const chunk = uniqueClassIds.slice(i, i + 100);
    const placeholders = chunk.map(() => '?').join(', ');
    const { results: foundClasses } = await dbAcademics
      .prepare(`SELECT id FROM classes WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .all();
    if ((foundClasses || []).length !== chunk.length) {
      throw new StudentsServiceError('NOT_FOUND', 'One or more target classes were not found.', 404);
    }
  }

  const enrollmentIds = input.items.map((item) => item.enrollmentId);
  if (new Set(enrollmentIds).size !== enrollmentIds.length) {
    throw new StudentsServiceError('CONFLICT', 'Duplicate enrollment IDs found in upgrade request.', 409);
  }

  const sourceEnrollmentMap = new Map();
  for (let i = 0; i < enrollmentIds.length; i += 100) {
    const chunk = enrollmentIds.slice(i, i + 100);
    const placeholders = chunk.map(() => '?').join(', ');
    const { results } = await dbStudents
      .prepare(
        `SELECT id, student_id, academic_session_id, class_id, roll_number, enrollment_status
         FROM enrollments
         WHERE id IN (${placeholders})`
      )
      .bind(...chunk)
      .all();
    for (const row of results || []) {
      sourceEnrollmentMap.set(row.id, row);
    }
  }

  const seenStudentIds = new Set();
  const seenTargetRolls = new Set();
  const targetClassIds = new Set();

  for (const item of input.items) {
    const src = sourceEnrollmentMap.get(item.enrollmentId);
    if (!src) {
      throw new StudentsServiceError('NOT_FOUND', `Source enrollment ${item.enrollmentId} not found.`, 404);
    }
    if (src.academic_session_id !== input.sourceSessionId) {
      throw new StudentsServiceError(
        'VALIDATION_ERROR',
        'Every selected enrollment must belong to the source academic session.',
        400
      );
    }
    if (src.enrollment_status !== 'ACTIVE') {
      throw new StudentsServiceError(
        'CONFLICT',
        'Only ACTIVE enrollments can be upgraded.',
        409
      );
    }
    if (seenStudentIds.has(src.student_id)) {
      throw new StudentsServiceError('CONFLICT', 'Duplicate student found in upgrade request.', 409);
    }
    seenStudentIds.add(src.student_id);

    const rollKey = `${item.targetClassId}::${item.rollNumber.trim().toLowerCase()}`;
    if (seenTargetRolls.has(rollKey)) {
      throw new StudentsServiceError(
        'CONFLICT',
        `Duplicate roll number "${item.rollNumber.trim()}" assigned within the same target class.`,
        409
      );
    }
    seenTargetRolls.add(rollKey);
    targetClassIds.add(item.targetClassId);
  }

  // Check existing enrollments in targetSessionId for student conflicts or roll number conflicts
  const existingTargetRes = await dbStudents
    .prepare(
      `SELECT student_id, class_id, roll_number
       FROM enrollments
       WHERE academic_session_id = ?`
    )
    .bind(input.targetSessionId)
    .all();

  const existingTargetStudentIds = new Set();
  const existingTargetRolls = new Set();
  for (const row of existingTargetRes.results || []) {
    existingTargetStudentIds.add(row.student_id);
    if (row.roll_number && targetClassIds.has(row.class_id)) {
      existingTargetRolls.add(`${row.class_id}::${String(row.roll_number).trim().toLowerCase()}`);
    }
  }

  for (const item of input.items) {
    const src = sourceEnrollmentMap.get(item.enrollmentId);
    if (existingTargetStudentIds.has(src.student_id)) {
      throw new StudentsServiceError(
        'CONFLICT',
        'One or more selected students are already enrolled in the target academic session.',
        409
      );
    }
    const rollKey = `${item.targetClassId}::${item.rollNumber.trim().toLowerCase()}`;
    if (existingTargetRolls.has(rollKey)) {
      throw new StudentsServiceError(
        'CONFLICT',
        `Roll number "${item.rollNumber.trim()}" is already taken in the target class and session.`,
        409
      );
    }
  }

  const timestamp = nowIso();
  let promotedCount = 0;
  let repeatedCount = 0;
  const createdEnrollments = [];

  const operations = input.items.map((item) => {
    const src = sourceEnrollmentMap.get(item.enrollmentId);
    const newEnrollmentId = crypto.randomUUID();
    const closeStatus = item.outcome === 'REPEATED' ? 'REPEATED' : 'PROMOTED';
    if (closeStatus === 'REPEATED') repeatedCount += 1;
    else promotedCount += 1;

    createdEnrollments.push({
      id: newEnrollmentId,
      studentId: src.student_id,
      academicSessionId: input.targetSessionId,
      classId: item.targetClassId,
      rollNumber: item.rollNumber.trim(),
      outcome: closeStatus,
    });

    return {
      enrollmentId: item.enrollmentId,
      closeStatus,
      auditStatement: studentAudit(dbStudents, actorSession, meta, 'UPDATE', 'ENROLLMENT', item.enrollmentId,
        { newEnrollmentId, closeStatus, academicSessionId: input.targetSessionId, classId: item.targetClassId }),
      newEnrollment: {
        id: newEnrollmentId,
        studentId: src.student_id,
        academicSessionId: input.targetSessionId,
        classId: item.targetClassId,
        rollNumber: item.rollNumber.trim(),
        enrollmentStatus: 'ACTIVE',
        startDate: input.startDate,
        endDate: null,
        createdAt: timestamp,
      },
    };
  });

  try {
    await bulkPromoteEnrollmentsBatch(dbStudents, operations);
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      throw new StudentsServiceError(
        'CONFLICT',
        'One or more students are already enrolled in the target academic session.',
        409
      );
    }
    throw error;
  }

  return {
    sourceSessionId: input.sourceSessionId,
    targetSessionId: input.targetSessionId,
    totalUpgraded: operations.length,
    promotedCount,
    repeatedCount,
    enrollments: createdEnrollments,
  };
}
