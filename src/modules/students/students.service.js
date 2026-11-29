import { formatDobPassword, hashPassword } from '@/lib/auth/crypto';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { nowIso } from '@/lib/dates/format';
import { createAuditOutboxStatement } from '@/modules/audit/audit.service';
import {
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
 * @param {{ page: number, pageSize: number, search?: string, lifecycleStatus?: string, classId?: string, academicSessionId?: string, rollNumber?: string }} query
 */
export async function listStudentsService(dbStudents, query) {
  return await listStudentsPaginated(dbStudents, {
    search: query.search,
    lifecycleStatus: query.lifecycleStatus,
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
 * Create a new student record in `DB_STUDENTS` with cross-D1 reference validation and `audit_outbox` persistence.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {Record<string, unknown>} workerEnv
 * @param {{ userId: string }} actorSession
 * @param {Record<string, unknown>} input
 * @param {{ clientIp: string, requestId: string }} meta
 */
export async function createStudentService(dbStudents, workerEnv, actorSession, input, meta) {
  let resolvedUserId = await resolveStudentLinkedUserId(workerEnv, {
    userId: input.userId,
    loginPhone: input.loginPhone,
  });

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
    const dobPassword = formatDobPassword(input.dateOfBirth);
    const initialPasswordHash = dobPassword ? await hashPassword(dobPassword) : null;

    await dbIdentity.batch([
      dbIdentity
        .prepare(
          `INSERT INTO users (id, phone_normalized, email, is_active, password_hash, created_at, updated_at)
           VALUES (?, ?, NULL, 1, ?, ?, ?)`
        )
        .bind(newUserId, syntheticPhone, initialPasswordHash, timestampNow, timestampNow),
      dbIdentity
        .prepare(
          `INSERT INTO user_roles (id, user_id, role_id, created_at)
           VALUES (?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), newUserId, studentRole.id, timestampNow),
    ]);
    resolvedUserId = newUserId;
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

  const timestamp = nowIso();
  const studentId = crypto.randomUUID();
  const studentFields = { ...input };
  delete studentFields.loginPhone;
  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'CREATE',
    entityType: 'STUDENT',
    entityId: studentId,
    newValues: {
      userId: resolvedUserId ?? null,
      admissionNumber: input.admissionNumber,
      fullName: input.fullName,
      lifecycleStatus: input.lifecycleStatus ?? 'ACTIVE',
    },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  try {
    await createStudentBatch(dbStudents, {
      student: {
        id: studentId,
        ...studentFields,
        userId: resolvedUserId ?? null,
        lifecycleStatus: input.lifecycleStatus ?? 'ACTIVE',
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      auditStatement,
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

  if (resolvedUserId && studentFields.dateOfBirth) {
    try {
      const dobPassword = formatDobPassword(studentFields.dateOfBirth);
      if (dobPassword) {
        const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
        const initialHash = await hashPassword(dobPassword);
        await dbIdentity
          .prepare(
            `UPDATE users
             SET password_hash = COALESCE(password_hash, ?),
                 updated_at = ?
             WHERE id = ?`
          )
          .bind(initialHash, timestamp, resolvedUserId)
          .run();
      }
    } catch {
      /* Student record is already persisted; login also supports lazy DOB verification. */
    }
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
 * Update student profile fields atomically with `DB_STUDENTS.audit_outbox`.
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
  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'STUDENT',
    entityId: studentId,
    oldValues: {
      userId: existing.userId ?? null,
      fullName: existing.fullName,
      photoFileId: existing.photoFileId,
      lifecycleStatus: existing.lifecycleStatus,
    },
    newValues: updateFields,
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  try {
    await updateStudentBatch(dbStudents, {
      studentId,
      fields: updateFields,
      nowIso: timestamp,
      auditStatement,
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
  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'STUDENT_LIFECYCLE',
    entityId: studentId,
    oldValues: { lifecycleStatus: existing.lifecycleStatus },
    newValues: { lifecycleStatus },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  await updateStudentBatch(dbStudents, {
    studentId,
    fields: { lifecycleStatus },
    nowIso: timestamp,
    auditStatement,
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
  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'CREATE',
    entityType: 'ENROLLMENT',
    entityId: enrollmentId,
    newValues: {
      studentId: input.studentId,
      academicSessionId: input.academicSessionId,
      classId: input.classId,
      enrollmentStatus: input.enrollmentStatus ?? 'ACTIVE',
    },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  try {
    await createEnrollmentBatch(dbStudents, {
      enrollment: {
        id: enrollmentId,
        ...input,
        enrollmentStatus: input.enrollmentStatus ?? 'ACTIVE',
        createdAt: timestamp,
      },
      auditStatement,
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
  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'ENROLLMENT_PROMOTION',
    entityId: enrollmentId,
    oldValues: { enrollmentStatus: existing.enrollmentStatus, classId: existing.classId },
    newValues: {
      newEnrollmentId,
      academicSessionId: input.academicSessionId,
      classId: input.classId,
      newStatus: input.newStatus ?? 'PROMOTED',
    },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  try {
    await promoteEnrollmentBatch(dbStudents, {
      enrollmentId,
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
      auditStatement,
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
