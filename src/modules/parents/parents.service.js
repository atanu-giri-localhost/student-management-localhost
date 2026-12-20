import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { nowIso } from '@/lib/dates/format';
import { createAuditOutboxStatement } from '@/modules/audit/audit.service';
import { toParentDetailDto, toParentProfileDto, toVerifiedChildDto } from '@/modules/parents/parents.dto';
import {
  createParentBatch,
  deleteParentBatch,
  findParentById,
  linkParentStudentBatch,
  listParentsPaginated,
  listVerifiedChildrenForParent,
  unlinkParentStudentBatch,
  updateParentBatch,
  updateParentStudentLinkBatch,
} from '@/modules/parents/parents.repository';

export class ParentsServiceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} status
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'ParentsServiceError';
    this.code = code;
    this.status = status;
  }
}

function isUniqueConstraintError(error) {
  return error instanceof Error && error.message.includes('UNIQUE constraint failed');
}

async function resolveActiveParentUserId(workerEnv, { userId, loginPhone, phoneNormalized }) {
  const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);

  if (userId) {
    const userRow = await dbIdentity
      .prepare('SELECT id, phone_normalized, is_active FROM users WHERE id = ? LIMIT 1')
      .bind(userId)
      .first();

    if (!userRow || userRow.is_active !== 1) {
      throw new ParentsServiceError(
        'VALIDATION_ERROR',
        'Referenced user account does not exist or is inactive.',
        400
      );
    }
    if (loginPhone && userRow.phone_normalized !== loginPhone) {
      throw new ParentsServiceError(
        'VALIDATION_ERROR',
        'Provided userId and loginPhone belong to different user accounts.',
        400
      );
    }
    if (phoneNormalized && userRow.phone_normalized !== phoneNormalized) {
      throw new ParentsServiceError(
        'VALIDATION_ERROR',
        'Provided phoneNormalized does not match the linked user account phone.',
        400
      );
    }
    return userRow.id;
  }

  const lookupPhone = loginPhone ?? phoneNormalized;
  const userRow = await dbIdentity
    .prepare('SELECT id, is_active FROM users WHERE phone_normalized = ? LIMIT 1')
    .bind(lookupPhone)
    .first();

  if (!userRow || userRow.is_active !== 1) {
    throw new ParentsServiceError(
      'VALIDATION_ERROR',
      'No active user account exists for the specified login phone.',
      400
    );
  }
  return userRow.id;
}

export async function createParentProfileService(dbStudents, workerEnv, actorSession, input, meta = {}) {
  const resolvedUserId = await resolveActiveParentUserId(workerEnv, {
    userId: input.userId,
    loginPhone: input.loginPhone,
    phoneNormalized: input.phoneNormalized,
  });

  const timestamp = nowIso();
  const parentId = crypto.randomUUID();
  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'CREATE',
    entityType: 'PARENT_PROFILE',
    entityId: parentId,
    newValues: {
      userId: resolvedUserId,
      fullName: input.fullName,
      relationshipType: input.relationshipType,
    },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  try {
    await createParentBatch(dbStudents, {
      parent: {
        id: parentId,
        userId: resolvedUserId,
        fullName: input.fullName,
        phoneNormalized: input.phoneNormalized,
        email: input.email ?? null,
        relationshipType: input.relationshipType,
        createdAt: timestamp,
      },
      auditStatement,
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new ParentsServiceError(
        'CONFLICT',
        'A parent profile for this user account already exists.',
        409
      );
    }
    throw error;
  }

  const dbIdentity = getDomainDb(workerEnv, D1_BINDINGS.IDENTITY);
  await dbIdentity
    .prepare(
      `INSERT OR IGNORE INTO user_roles (id, user_id, role_id)
       SELECT ?, ?, r.id FROM roles r WHERE r.name = 'PARENT'`
    )
    .bind(crypto.randomUUID(), resolvedUserId)
    .run();

  return toParentDetailDto(await findParentById(dbStudents, parentId), { isAdmin: true });
}

export async function getParentProfileService(dbStudents, parentId, options = {}) {
  const verifiedOnly = Boolean(options.verifiedOnly);
  const parent = await findParentById(dbStudents, parentId, { verifiedOnly });
  if (!parent) {
    throw new ParentsServiceError('NOT_FOUND', 'Parent profile not found.', 404);
  }
  return toParentDetailDto(parent, { isAdmin: !verifiedOnly });
}

/**
 * List parent profiles with bounded pagination and optional search.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {{ page: number, pageSize: number, search?: string }} query
 */
export async function listParentsService(dbStudents, query) {
  const result = await listParentsPaginated(dbStudents, {
    search: query.search,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  return {
    total: result.total,
    parents: result.parents.map(toParentProfileDto),
  };
}

export async function updateParentProfileService(dbStudents, actorSession, parentId, input, meta = {}) {
  const existing = await findParentById(dbStudents, parentId);
  if (!existing) {
    throw new ParentsServiceError('NOT_FOUND', 'Parent profile not found.', 404);
  }

  const timestamp = nowIso();
  const phoneChanged =
    input.phoneNormalized !== undefined && input.phoneNormalized !== existing.phoneNormalized;

  let dbIdentity = null;
  let identitySynced = false;

  if (phoneChanged) {
    dbIdentity = meta?.workerEnv?.[D1_BINDINGS.IDENTITY] ?? null;
    if (!dbIdentity) {
      throw new ParentsServiceError(
        'VALIDATION_ERROR',
        'Identity database is required to update a parent phone number.',
        400
      );
    }

    try {
      await dbIdentity.batch([
        dbIdentity
          .prepare('UPDATE users SET phone_normalized = ?, updated_at = ? WHERE id = ?')
          .bind(input.phoneNormalized, timestamp, existing.userId),
        dbIdentity
          .prepare(
            `UPDATE sessions
             SET revoked_at = ?
             WHERE user_id = ?
               AND revoked_at IS NULL
               AND (active_role = 'PARENT' OR active_role IS NULL)`
          )
          .bind(timestamp, existing.userId),
        createAuditOutboxStatement(dbIdentity, {
          actorUserId: actorSession.userId,
          action: 'UPDATE',
          entityType: 'USER',
          entityId: existing.userId,
          oldValues: { phoneNormalized: existing.phoneNormalized },
          newValues: { phoneNormalized: input.phoneNormalized, sessionsRevoked: true },
          ipAddress: meta.clientIp,
          requestId: meta.requestId,
          createdAt: timestamp,
        }),
      ]);
      identitySynced = true;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ParentsServiceError(
          'CONFLICT',
          'Another user account already uses this phone number.',
          409
        );
      }
      throw error;
    }
  }

  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'PARENT_PROFILE',
    entityId: parentId,
    oldValues: {
      fullName: existing.fullName,
      phoneNormalized: existing.phoneNormalized,
      relationshipType: existing.relationshipType,
    },
    newValues: input,
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  try {
    await updateParentBatch(dbStudents, {
      parentId,
      fields: input,
      auditStatement,
    });
  } catch (error) {
    if (identitySynced && dbIdentity) {
      try {
        await dbIdentity
          .prepare('UPDATE users SET phone_normalized = ?, updated_at = ? WHERE id = ?')
          .bind(existing.phoneNormalized, nowIso(), existing.userId)
          .run();
      } catch {
        console.warn(
          JSON.stringify({
            level: 'WARN',
            event: 'PARENT_IDENTITY_ROLLBACK_FAILED',
            userId: existing.userId,
            requestId: meta?.requestId ?? null,
          })
        );
      }
    }
    throw error;
  }

  return toParentDetailDto(await findParentById(dbStudents, parentId), { isAdmin: true });
}

export async function deleteParentProfileService(dbStudents, actorSession, parentId, meta = {}) {
  const existing = await findParentById(dbStudents, parentId);
  if (!existing) {
    throw new ParentsServiceError('NOT_FOUND', 'Parent profile not found.', 404);
  }

  const timestamp = nowIso();
  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'DELETE',
    entityType: 'PARENT_PROFILE',
    entityId: parentId,
    oldValues: {
      userId: existing.userId,
      unlinkedStudentIds: (existing.children || []).map((c) => c.studentId),
      fullName: existing.fullName,
      phoneNormalized: existing.phoneNormalized,
    },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  await deleteParentBatch(dbStudents, { parentId, auditStatement });

  const dbIdentity = meta?.workerEnv?.[D1_BINDINGS.IDENTITY] ?? null;
  if (existing.userId && dbIdentity) {
    await dbIdentity.batch([
      dbIdentity
        .prepare(
          `UPDATE sessions
           SET revoked_at = ?
           WHERE user_id = ?
             AND revoked_at IS NULL
             AND (active_role = 'PARENT' OR active_role IS NULL)`
        )
        .bind(timestamp, existing.userId),
      createAuditOutboxStatement(dbIdentity, {
        actorUserId: actorSession.userId,
        action: 'REVOKE',
        entityType: 'SESSION',
        entityId: existing.userId,
        newValues: { reason: 'PARENT_PROFILE_DELETED', parentId },
        ipAddress: meta.clientIp,
        requestId: meta.requestId,
        createdAt: timestamp,
        onlyIfChanged: true,
      }),
    ]);
  }

  return { id: parentId };
}

export async function getMyChildrenService(dbStudents, parentProfileId) {
  const children = await listVerifiedChildrenForParent(dbStudents, parentProfileId);
  return children.map(toVerifiedChildDto);
}

export async function linkParentStudentService(dbStudents, actorSession, parentId, input, meta = {}) {
  const [parentRow, studentRow] = await dbStudents.batch([
    dbStudents.prepare('SELECT id FROM parent_profiles WHERE id = ? LIMIT 1').bind(parentId),
    dbStudents.prepare('SELECT id FROM students WHERE id = ? LIMIT 1').bind(input.studentId),
  ]);

  if (!parentRow.results?.[0]) {
    throw new ParentsServiceError('NOT_FOUND', 'Parent profile not found.', 404);
  }
  if (!studentRow.results?.[0]) {
    throw new ParentsServiceError('NOT_FOUND', 'Student not found.', 404);
  }

  const timestamp = nowIso();
  const linkId = crypto.randomUUID();
  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'CREATE',
    entityType: 'PARENT_STUDENT',
    entityId: linkId,
    newValues: {
      parentProfileId: parentId,
      studentId: input.studentId,
      isPrimary: input.isPrimary,
      verificationStatus: input.verificationStatus,
    },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  try {
    await linkParentStudentBatch(dbStudents, {
      link: {
        id: linkId,
        parentProfileId: parentId,
        studentId: input.studentId,
        isPrimaryInt: input.isPrimary ? 1 : 0,
        verificationStatus: input.verificationStatus,
        createdAt: timestamp,
      },
      auditStatement,
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new ParentsServiceError(
        'CONFLICT',
        'This parent is already linked to the specified student.',
        409
      );
    }
    throw error;
  }

  return toParentDetailDto(await findParentById(dbStudents, parentId), { isAdmin: true });
}

export async function unlinkParentStudentService(dbStudents, actorSession, parentId, studentId, meta = {}) {
  const existingLink = await dbStudents
    .prepare(
      'SELECT id, is_primary, verification_status FROM parent_students WHERE parent_profile_id = ? AND student_id = ? LIMIT 1'
    )
    .bind(parentId, studentId)
    .first();

  if (!existingLink) {
    throw new ParentsServiceError('NOT_FOUND', 'Parent-student relationship not found.', 404);
  }

  const timestamp = nowIso();
  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'UNLINK',
    entityType: 'PARENT_STUDENT',
    entityId: existingLink.id,
    oldValues: {
      parentProfileId: parentId,
      studentId,
      isPrimary: existingLink.is_primary === 1,
      verificationStatus: existingLink.verification_status,
    },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  await unlinkParentStudentBatch(dbStudents, {
    parentProfileId: parentId,
    studentId,
    auditStatement,
  });

  return {
    unlinked: true,
    parentProfileId: parentId,
    studentId,
  };
}

export async function updateParentStudentLinkService(
  dbStudents,
  actorSession,
  parentId,
  studentId,
  input,
  meta = {}
) {
  const existingLink = await dbStudents
    .prepare(
      'SELECT id, is_primary, verification_status FROM parent_students WHERE parent_profile_id = ? AND student_id = ? LIMIT 1'
    )
    .bind(parentId, studentId)
    .first();

  if (!existingLink) {
    throw new ParentsServiceError('NOT_FOUND', 'Parent-student relationship not found.', 404);
  }

  const nextIsPrimary =
    input.isPrimary !== undefined ? Boolean(input.isPrimary) : existingLink.is_primary === 1;
  const nextVerificationStatus = input.verificationStatus ?? existingLink.verification_status;
  const timestamp = nowIso();

  const auditStatement = createAuditOutboxStatement(dbStudents, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'PARENT_STUDENT',
    entityId: existingLink.id,
    oldValues: {
      parentProfileId: parentId,
      studentId,
      isPrimary: existingLink.is_primary === 1,
      verificationStatus: existingLink.verification_status,
    },
    newValues: {
      parentProfileId: parentId,
      studentId,
      isPrimary: nextIsPrimary,
      verificationStatus: nextVerificationStatus,
    },
    ipAddress: meta.clientIp,
    requestId: meta.requestId,
    createdAt: timestamp,
  });

  await updateParentStudentLinkBatch(dbStudents, {
    parentProfileId: parentId,
    studentId,
    isPrimaryInt: nextIsPrimary ? 1 : 0,
    verificationStatus: nextVerificationStatus,
    auditStatement,
  });

  return toParentDetailDto(await findParentById(dbStudents, parentId), { isAdmin: true });
}
