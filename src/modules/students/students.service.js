import { createAuditOutboxStatement } from '@/modules/audit/audit.service';
import { formatDobPassword, hashPassword } from '@/lib/auth/crypto';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { nowIso, todayIsoDate } from '@/lib/dates/format';
import { toEnrollmentDto, toStudentListItemDto } from '@/modules/students/students.dto';
import {
  bulkPromoteEnrollmentsBatch,
  createEnrollmentBatch,
  createStudentBatch,
  findDuplicateStudentConflicts,
  findEnrollmentById,
  findStudentById,
  findStudentSummaryById,
  listEnrollmentsPaginated,
  listStudentsPaginated,
  promoteEnrollmentBatch,
  updateStudentBatch,
} from '@/modules/students/students.repository';

const MAX_IN_CHUNK = 90;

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

function isUniqueConstraintError(error) {
  return error instanceof Error && error.message.includes('UNIQUE constraint failed');
}

function isNotNullConstraintError(error) {
  return error instanceof Error && error.message.includes('NOT NULL constraint failed');
}

function mapEnrollmentConflictError(error, defaultMessage) {
  const msg = error instanceof Error ? error.message : '';
  if (msg.includes('idx_enrollments_active_roll')) {
    return new StudentsServiceError(
      'CONFLICT',
      'This roll number is already assigned to an active student in this class and session.',
      409
    );
  }
  if (msg.includes('idx_enrollments_single_active_student')) {
    return new StudentsServiceError(
      'CONFLICT',
      'One or more students already have an ACTIVE enrollment.',
      409
    );
  }
  return new StudentsServiceError('CONFLICT', defaultMessage, 409);
}

/**
 * List students with bounded pagination and filters.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {{ page: number, pageSize: number, search?: string, lifecycleStatus?: string, gender?: string, bloodGroup?: string, classId?: string, academicSessionId?: string, rollNumber?: string }} query
 */
export async function listStudentsService(dbStudents, query) {
  const result = await listStudentsPaginated(dbStudents, {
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

  return {
    total: result.total,
    students: result.students.map(toStudentListItemDto),
  };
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

function studentAudit(db, actorSession, meta, action, entityType, entityId, newValues, oldValues = undefined, options = {}) {
  return createAuditOutboxStatement(db, {
    actorUserId: actorSession?.userId,
    action,
    entityType,
    entityId,
    oldValues,
    newValues,
    ipAddress: meta?.clientIp,
    requestId: meta?.requestId,
    onlyIfChanged: options.onlyIfChanged ?? false,
  });
}

async function assertStudentPhotoFileValid(dbStudents, photoFileId, studentId = null) {
  if (!photoFileId) return;
  const fileRow = await dbStudents
    .prepare(
      `SELECT id, category, owner_entity_type, owner_entity_id
       FROM file_objects
       WHERE id = ?
       LIMIT 1`
    )
    .bind(photoFileId)
    .first();

  if (!fileRow) {
    throw new StudentsServiceError('VALIDATION_ERROR', 'Referenced photo file does not exist.', 400);
  }
  if (fileRow.category !== 'STUDENT_PHOTO') {
    throw new StudentsServiceError(
      'VALIDATION_ERROR',
      'Referenced photo file must belong to the STUDENT_PHOTO category.',
      400
    );
  }
  if (fileRow.owner_entity_type && fileRow.owner_entity_type !== 'STUDENT') {
    throw new StudentsServiceError(
      'VALIDATION_ERROR',
      'Referenced photo file belongs to a non-student entity.',
      400
    );
  }
  if (fileRow.owner_entity_id && (!studentId || fileRow.owner_entity_id !== studentId)) {
    throw new StudentsServiceError(
      'VALIDATION_ERROR',
      'Referenced photo file belongs to another student.',
      400
    );
  }
}

async function revokeStudentSessionsIfNeeded(workerEnv, actorSession, userId, lifecycleStatus, meta) {
  if ((lifecycleStatus !== 'LEFT' && lifecycleStatus !== 'INACTIVE') || !userId) {
    return;
  }
  const dbIdentity = workerEnv?.[D1_BINDINGS.IDENTITY];
  if (!dbIdentity) {
    return;
  }

  const timestamp = nowIso();
  await dbIdentity.batch([
    dbIdentity
      .prepare(
        `UPDATE sessions
         SET revoked_at = ?
         WHERE user_id = ?
           AND revoked_at IS NULL
           AND (active_role = 'STUDENT' OR active_role IS NULL)`
      )
      .bind(timestamp, userId),
    createAuditOutboxStatement(dbIdentity, {
      actorUserId: actorSession?.userId ?? null,
      action: 'REVOKE',
      entityType: 'SESSION',
      entityId: userId,
      newValues: { reason: 'STUDENT_LIFECYCLE', lifecycleStatus },
      ipAddress: meta?.clientIp ?? null,
      requestId: meta?.requestId ?? null,
      createdAt: timestamp,
      onlyIfChanged: true,
    }),
  ]);
}

/**
 * Create a new student record in `DB_STUDENTS` with cross-D1 reference validation,
 * duplicate identity protection, and compensating rollback for `autoCreateLogin`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {Record<string, unknown>} workerEnv
 * @param {{ userId: string }} actorSession
 * @param {Record<string, unknown>} input
 */
export async function createStudentService(dbStudents, workerEnv, actorSession, input, meta = {}) {
  const normalizedAdmissionNumber = String(input.admissionNumber).trim();

  let resolvedUserId = await resolveStudentLinkedUserId(workerEnv, {
    userId: input.userId,
    loginPhone: input.loginPhone,
  });

  if (input.photoFileId) {
    await assertStudentPhotoFileValid(dbStudents, input.photoFileId, null);
  }

  const conflicts = await findDuplicateStudentConflicts(dbStudents, {
    admissionNumber: normalizedAdmissionNumber,
    fullName: input.fullName,
    dateOfBirth: input.dateOfBirth,
    emergencyContactPhone: input.emergencyContactPhone,
    userId: resolvedUserId ?? null,
  });

  if (conflicts.admissionConflict) {
    throw new StudentsServiceError(
      'CONFLICT',
      'A student with this admission number already exists.',
      409
    );
  }
  if (conflicts.identityConflict && !input.allowDuplicateIdentity) {
    throw new StudentsServiceError(
      'DUPLICATE_STUDENT',
      `A student with matching name, date of birth, and emergency contact phone already exists (${conflicts.identityConflict.admission_number}).`,
      409
    );
  }
  if (conflicts.userConflict) {
    throw new StudentsServiceError(
      'CONFLICT',
      'A student linked to this user account already exists.',
      409
    );
  }

  let createdIdentityUserId = null;
  let createdIdentityAuditId = null;
  let dbIdentity = null;

  if (!resolvedUserId && input.autoCreateLogin) {
    dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
    const studentRole = await dbIdentity
      .prepare("SELECT id FROM roles WHERE name = 'STUDENT' LIMIT 1")
      .first();
    if (!studentRole?.id) {
      throw new StudentsServiceError('INTERNAL_ERROR', 'STUDENT role is not configured in DB_IDENTITY.', 500);
    }

    const defaultDobPassword = formatDobPassword(input.dateOfBirth);
    if (!defaultDobPassword) {
      throw new StudentsServiceError(
        'VALIDATION_ERROR',
        'A valid date of birth is required to create a student login account.',
        400
      );
    }
    const defaultPasswordHash = await hashPassword(defaultDobPassword);

    const newUserId = crypto.randomUUID();
    const randomSuffix = String(crypto.getRandomValues(new Uint32Array(1))[0]).padStart(10, '0');
    // Reserved non-routable +000 prefix (ITU E.164 forbids country codes starting with 0)
    const syntheticPhone = `+000${Date.now().toString().slice(-6)}${randomSuffix.slice(0, 8)}`;
    const timestampNow = nowIso();
    const identityAuditId = crypto.randomUUID();

    await dbIdentity.batch([
      dbIdentity
        .prepare(
          `INSERT INTO users (id, phone_normalized, email, is_active, password_hash, must_change_password, created_at, updated_at)
           VALUES (?, ?, NULL, 1, ?, 0, ?, ?)`
        )
        .bind(newUserId, syntheticPhone, defaultPasswordHash, timestampNow, timestampNow),
      dbIdentity
        .prepare(
          `INSERT INTO user_roles (id, user_id, role_id, created_at)
           VALUES (?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), newUserId, studentRole.id, timestampNow),
      createAuditOutboxStatement(dbIdentity, {
        id: identityAuditId,
        actorUserId: actorSession?.userId,
        action: 'CREATE',
        entityType: 'USER',
        entityId: newUserId,
        newValues: { roles: ['STUDENT'] },
        ipAddress: meta?.clientIp,
        requestId: meta?.requestId,
        createdAt: timestampNow,
      }),
    ]);
    resolvedUserId = newUserId;
    createdIdentityUserId = newUserId;
    createdIdentityAuditId = identityAuditId;
  }

  const timestamp = nowIso();
  const studentId = crypto.randomUUID();

  try {
    await createStudentBatch(dbStudents, {
      auditStatement: studentAudit(dbStudents, actorSession, meta, 'CREATE', 'STUDENT', studentId, {
        userId: resolvedUserId ?? null,
      }),
      student: {
        id: studentId,
        userId: resolvedUserId ?? null,
        admissionNumber: normalizedAdmissionNumber,
        fullName: input.fullName,
        dateOfBirth: input.dateOfBirth,
        gender: input.gender,
        bloodGroup: input.bloodGroup ?? null,
        photoFileId: input.photoFileId ?? null,
        contactPhone: input.contactPhone ?? null,
        residentialAddress: input.residentialAddress ?? null,
        emergencyContactName: input.emergencyContactName,
        emergencyContactPhone: input.emergencyContactPhone,
        lifecycleStatus: input.lifecycleStatus ?? 'ACTIVE',
        admissionDate: input.admissionDate,
        createdAt: timestamp,
        updatedAt: timestamp,
        updatedBy: actorSession?.userId ?? null,
      },
    });
  } catch (error) {
    if (createdIdentityUserId && dbIdentity) {
      try {
        await dbIdentity.batch([
          dbIdentity.prepare('DELETE FROM user_roles WHERE user_id = ?').bind(createdIdentityUserId),
          dbIdentity.prepare('DELETE FROM audit_outbox WHERE id = ?').bind(createdIdentityAuditId),
          dbIdentity.prepare('DELETE FROM users WHERE id = ?').bind(createdIdentityUserId),
        ]);
      } catch {
        console.warn(
          JSON.stringify({
            level: 'WARN',
            event: 'STUDENT_IDENTITY_ROLLBACK_FAILED',
            userId: createdIdentityUserId,
            requestId: meta?.requestId ?? null,
          })
        );
      }
    }

    if (isUniqueConstraintError(error)) {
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
export async function updateStudentService(dbStudents, actorSession, studentId, input, meta = {}) {
  const existing = await findStudentSummaryById(dbStudents, studentId);
  if (!existing) {
    throw new StudentsServiceError('NOT_FOUND', 'Student not found.', 404);
  }

  if (input.photoFileId) {
    await assertStudentPhotoFileValid(dbStudents, input.photoFileId, studentId);
  }

  const { loginPhone, userId, ...restInput } = input;
  const updateFields = { ...restInput };
  let resolvedUserIdForLifecycle = existing.userId;

  if (userId !== undefined || loginPhone !== undefined) {
    const resolvedUserId = await resolveStudentLinkedUserId(meta?.workerEnv ?? {}, {
      userId,
      loginPhone,
    });
    updateFields.userId = resolvedUserId ?? null;
    resolvedUserIdForLifecycle = updateFields.userId;
  }

  const lifecycleTransition =
    input.lifecycleStatus !== undefined && input.lifecycleStatus !== existing.lifecycleStatus
      ? input.lifecycleStatus
      : null;
  const shouldCloseEnrollments =
    lifecycleTransition === 'LEFT' || lifecycleTransition === 'INACTIVE';

  const timestamp = nowIso();

  try {
    await updateStudentBatch(dbStudents, {
      studentId,
      fields: updateFields,
      closeEnrollmentsEndDate: shouldCloseEnrollments ? todayIsoDate() : null,
      auditStatement: studentAudit(
        dbStudents,
        actorSession,
        meta,
        'UPDATE',
        'STUDENT',
        studentId,
        { changedFields: Object.keys(updateFields), ...(lifecycleTransition ? { lifecycleStatus: lifecycleTransition } : {}) },
        lifecycleTransition ? { lifecycleStatus: existing.lifecycleStatus } : undefined
      ),
      nowIso: timestamp,
      actorUserId: actorSession?.userId ?? null,
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new StudentsServiceError(
        'CONFLICT',
        'A student linked to this user account already exists.',
        409
      );
    }
    throw error;
  }

  if (shouldCloseEnrollments) {
    await revokeStudentSessionsIfNeeded(
      meta?.workerEnv,
      actorSession,
      resolvedUserIdForLifecycle,
      lifecycleTransition,
      meta
    );
  }

  return await findStudentById(dbStudents, studentId);
}

/**
 * Update student lifecycle status (`ACTIVE`, `INACTIVE`, `ALUMNI`, `LEFT`) without deleting historical records.
 * Closes active enrollments and revokes `DB_IDENTITY` sessions when transitioning to `LEFT` or `INACTIVE`.
 */
export async function updateStudentLifecycleService(
  dbStudents,
  actorSession,
  studentId,
  lifecycleStatus,
  meta = {}
) {
  const existing = await findStudentSummaryById(dbStudents, studentId);
  if (!existing) {
    throw new StudentsServiceError('NOT_FOUND', 'Student not found.', 404);
  }

  const shouldCloseEnrollments = lifecycleStatus === 'LEFT' || lifecycleStatus === 'INACTIVE';
  const timestamp = nowIso();

  await updateStudentBatch(dbStudents, {
    studentId,
    fields: { lifecycleStatus },
    closeEnrollmentsEndDate: shouldCloseEnrollments ? todayIsoDate() : null,
    auditStatement: studentAudit(
      dbStudents,
      actorSession,
      meta,
      'UPDATE',
      'STUDENT',
      studentId,
      { lifecycleStatus },
      { lifecycleStatus: existing.lifecycleStatus },
      { onlyIfChanged: existing.lifecycleStatus === lifecycleStatus }
    ),
    nowIso: timestamp,
    actorUserId: actorSession?.userId ?? null,
  });

  if (shouldCloseEnrollments) {
    await revokeStudentSessionsIfNeeded(
      meta?.workerEnv,
      actorSession,
      existing.userId,
      lifecycleStatus,
      meta
    );
  }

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
  const result = await listEnrollmentsPaginated(dbStudents, {
    studentId: query.studentId,
    academicSessionId: query.academicSessionId,
    classId: query.classId,
    enrollmentStatus: query.enrollmentStatus,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });

  return {
    total: result.total,
    enrollments: result.enrollments.map(toEnrollmentDto),
  };
}

/**
 * Validate that an `ACTIVE` student exists in `DB_STUDENTS` and that the academic session and
 * class exist in `DB_ACADEMICS` (cross-D1 soft references).
 */
async function assertEnrollmentReferences(dbStudents, workerEnv, { studentId, academicSessionId, classId }) {
  const student = await findStudentSummaryById(dbStudents, studentId);
  if (!student) {
    throw new StudentsServiceError('VALIDATION_ERROR', 'Referenced student does not exist.', 400);
  }
  if (student.lifecycleStatus !== 'ACTIVE') {
    throw new StudentsServiceError(
      'VALIDATION_ERROR',
      'Only ACTIVE students can be enrolled.',
      400
    );
  }

  const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);
  const [sessionRes, classRes] = await dbAcademics.batch([
    dbAcademics.prepare('SELECT id FROM academic_sessions WHERE id = ? LIMIT 1').bind(academicSessionId),
    dbAcademics.prepare('SELECT id FROM classes WHERE id = ? LIMIT 1').bind(classId),
  ]);
  if (!sessionRes.results?.[0]) {
    throw new StudentsServiceError('VALIDATION_ERROR', 'Referenced academic session does not exist.', 400);
  }
  if (!classRes.results?.[0]) {
    throw new StudentsServiceError('VALIDATION_ERROR', 'Referenced class does not exist.', 400);
  }
}

/**
 * Create a session-scoped enrollment for a student.
 */
export async function createEnrollmentService(dbStudents, workerEnv, actorSession, input, meta = {}) {
  await assertEnrollmentReferences(dbStudents, workerEnv, input);

  const timestamp = nowIso();
  const enrollmentId = crypto.randomUUID();

  try {
    await createEnrollmentBatch(dbStudents, {
      auditStatement: studentAudit(dbStudents, actorSession, meta, 'CREATE', 'ENROLLMENT', enrollmentId, {
        studentId: input.studentId,
        academicSessionId: input.academicSessionId,
        classId: input.classId,
      }),
      enrollment: {
        id: enrollmentId,
        ...input,
        enrollmentStatus: input.enrollmentStatus ?? 'ACTIVE',
        createdAt: timestamp,
      },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw mapEnrollmentConflictError(
        error,
        'This student is already enrolled in the selected academic session.'
      );
    }
    throw error;
  }

  return toEnrollmentDto(await findEnrollmentById(dbStudents, enrollmentId));
}

/**
 * Promote a student from their current `ACTIVE` enrollment into a new academic session/class.
 * Closes the current enrollment (`PROMOTED`/`REPEATED`) and opens the new one atomically.
 */
export async function promoteEnrollmentService(
  dbStudents,
  workerEnv,
  actorSession,
  enrollmentId,
  input,
  meta = {}
) {
  const existing = await findEnrollmentById(dbStudents, enrollmentId);
  if (!existing) {
    throw new StudentsServiceError('NOT_FOUND', 'Enrollment not found.', 404);
  }
  if (existing.enrollmentStatus !== 'ACTIVE') {
    throw new StudentsServiceError(
      'CONFLICT',
      'Only ACTIVE enrollments can be promoted or repeated.',
      409
    );
  }

  await assertEnrollmentReferences(dbStudents, workerEnv, {
    studentId: existing.studentId,
    academicSessionId: input.academicSessionId,
    classId: input.classId,
  });

  const timestamp = nowIso();
  const newEnrollmentId = crypto.randomUUID();

  try {
    const results = await promoteEnrollmentBatch(dbStudents, {
      enrollmentId,
      auditStatement: studentAudit(dbStudents, actorSession, meta, 'UPDATE', 'ENROLLMENT', enrollmentId, {
        newEnrollmentId,
        academicSessionId: input.academicSessionId,
        classId: input.classId,
      }),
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
    if (results?.[0]?.meta?.changes !== 1 || results?.[1]?.meta?.changes !== 1) {
      throw new StudentsServiceError(
        'CONFLICT',
        'Source enrollment is no longer ACTIVE or could not be promoted.',
        409
      );
    }
  } catch (error) {
    if (error instanceof StudentsServiceError) {
      throw error;
    }
    if (isNotNullConstraintError(error)) {
      throw new StudentsServiceError(
        'CONFLICT',
        'Source enrollment is no longer ACTIVE or could not be promoted.',
        409
      );
    }
    if (isUniqueConstraintError(error)) {
      throw mapEnrollmentConflictError(
        error,
        'This student is already enrolled in the target academic session.'
      );
    }
    throw error;
  }

  return toEnrollmentDto(await findEnrollmentById(dbStudents, newEnrollmentId));
}

/**
 * Bulk-upgrade (promote or repeat) a batch of active enrollments from a source
 * academic session into a target academic session with updated roll numbers,
 * executed atomically inside a single `dbStudents.batch()` call.
 */
export async function bulkPromoteEnrollmentsService(
  dbStudents,
  workerEnv,
  actorSession,
  input,
  meta = {}
) {
  const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);

  const uniqueClassIds = [...new Set(input.items.map((item) => item.targetClassId))];
  const academicsStatements = [
    dbAcademics
      .prepare('SELECT id, name FROM academic_sessions WHERE id = ? LIMIT 1')
      .bind(input.sourceSessionId),
    dbAcademics
      .prepare('SELECT id, name FROM academic_sessions WHERE id = ? LIMIT 1')
      .bind(input.targetSessionId),
  ];
  const classChunkSizes = [];
  for (let i = 0; i < uniqueClassIds.length; i += MAX_IN_CHUNK) {
    const chunk = uniqueClassIds.slice(i, i + MAX_IN_CHUNK);
    const placeholders = chunk.map(() => '?').join(', ');
    academicsStatements.push(
      dbAcademics.prepare(`SELECT id FROM classes WHERE id IN (${placeholders})`).bind(...chunk)
    );
    classChunkSizes.push(chunk.length);
  }

  const academicsResults = await dbAcademics.batch(academicsStatements);
  if (!academicsResults[0]?.results?.[0]) {
    throw new StudentsServiceError('NOT_FOUND', 'Source academic session not found.', 404);
  }
  if (!academicsResults[1]?.results?.[0]) {
    throw new StudentsServiceError('NOT_FOUND', 'Target academic session not found.', 404);
  }
  for (let i = 0; i < classChunkSizes.length; i += 1) {
    if ((academicsResults[2 + i]?.results || []).length !== classChunkSizes[i]) {
      throw new StudentsServiceError('NOT_FOUND', 'One or more target classes were not found.', 404);
    }
  }

  const enrollmentIds = input.items.map((item) => item.enrollmentId);
  if (new Set(enrollmentIds).size !== enrollmentIds.length) {
    throw new StudentsServiceError('CONFLICT', 'Duplicate enrollment IDs found in upgrade request.', 409);
  }

  const sourceStatements = [];
  for (let i = 0; i < enrollmentIds.length; i += MAX_IN_CHUNK) {
    const chunk = enrollmentIds.slice(i, i + MAX_IN_CHUNK);
    const placeholders = chunk.map(() => '?').join(', ');
    sourceStatements.push(
      dbStudents
        .prepare(
          `SELECT e.id, e.student_id, e.academic_session_id, e.class_id, e.roll_number,
                  e.enrollment_status, s.lifecycle_status AS student_lifecycle_status
           FROM enrollments e
           INNER JOIN students s ON s.id = e.student_id
           WHERE e.id IN (${placeholders})`
        )
        .bind(...chunk)
    );
  }

  const sourceEnrollmentMap = new Map();
  const sourceBatchRes = await dbStudents.batch(sourceStatements);
  for (const res of sourceBatchRes) {
    for (const row of res.results || []) {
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
    if (src.student_lifecycle_status !== 'ACTIVE') {
      throw new StudentsServiceError(
        'CONFLICT',
        'Only ACTIVE students can be upgraded.',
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

  // Scoped target-session conflict check across student IDs and target classes (chunked <= 90)
  const studentIdList = [...seenStudentIds];
  const targetClassIdList = [...targetClassIds];
  const targetCheckStatements = [];

  for (let i = 0; i < studentIdList.length; i += MAX_IN_CHUNK) {
    const chunk = studentIdList.slice(i, i + MAX_IN_CHUNK);
    const placeholders = chunk.map(() => '?').join(', ');
    targetCheckStatements.push(
      dbStudents
        .prepare(
          `SELECT student_id
           FROM enrollments
           WHERE academic_session_id = ?
             AND student_id IN (${placeholders})`
        )
        .bind(input.targetSessionId, ...chunk)
    );
  }

  for (let i = 0; i < targetClassIdList.length; i += MAX_IN_CHUNK) {
    const chunk = targetClassIdList.slice(i, i + MAX_IN_CHUNK);
    const placeholders = chunk.map(() => '?').join(', ');
    targetCheckStatements.push(
      dbStudents
        .prepare(
          `SELECT class_id, roll_number
           FROM enrollments
           WHERE academic_session_id = ?
             AND enrollment_status = 'ACTIVE'
             AND roll_number IS NOT NULL
             AND class_id IN (${placeholders})`
        )
        .bind(input.targetSessionId, ...chunk)
    );
  }

  const existingTargetStudentIds = new Set();
  const existingTargetRolls = new Set();
  if (targetCheckStatements.length > 0) {
    const targetCheckRes = await dbStudents.batch(targetCheckStatements);
    for (const res of targetCheckRes) {
      for (const row of res.results || []) {
        if (row.student_id) {
          existingTargetStudentIds.add(row.student_id);
        }
        if (row.class_id && row.roll_number) {
          existingTargetRolls.add(`${row.class_id}::${String(row.roll_number).trim().toLowerCase()}`);
        }
      }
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

  const batchAuditStatement = studentAudit(
    dbStudents,
    actorSession,
    meta,
    'UPDATE',
    'ENROLLMENT_BULK_PROMOTE',
    input.targetSessionId,
    {
      sourceSessionId: input.sourceSessionId,
      targetSessionId: input.targetSessionId,
      totalUpgraded: operations.length,
      promotedCount,
      repeatedCount,
      enrollmentIds: operations.map((op) => op.enrollmentId),
    }
  );

  try {
    const results = await bulkPromoteEnrollmentsBatch(dbStudents, operations, batchAuditStatement);
    for (let i = 0; i < operations.length; i += 1) {
      if (results?.[i * 2]?.meta?.changes !== 1 || results?.[i * 2 + 1]?.meta?.changes !== 1) {
        throw new StudentsServiceError(
          'CONFLICT',
          'One or more enrollments could not be upgraded because their status changed concurrently.',
          409
        );
      }
    }
  } catch (error) {
    if (error instanceof StudentsServiceError) {
      throw error;
    }
    if (isNotNullConstraintError(error)) {
      throw new StudentsServiceError(
        'CONFLICT',
        'One or more enrollments could not be upgraded because their status changed concurrently.',
        409
      );
    }
    if (isUniqueConstraintError(error)) {
      throw mapEnrollmentConflictError(
        error,
        'One or more students are already enrolled in the target academic session.'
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
