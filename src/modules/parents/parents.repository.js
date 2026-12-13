/**
 * Direct Cloudflare D1 (`DB_STUDENTS`) repository for `parent_profiles` and `parent_students`.
 */

function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function mapParentRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    fullName: row.full_name,
    phoneNormalized: row.phone_normalized,
    email: row.email ?? null,
    relationshipType: row.relationship_type,
    ...(row.linked_children_count !== undefined
      ? { linkedChildrenCount: Number(row.linked_children_count ?? 0) }
      : {}),
    createdAt: row.created_at,
  };
}

/**
 * Fetch a parent profile by ID along with linked children.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {string} parentId
 * @param {{ verifiedOnly?: boolean }} [options]
 */
export async function findParentById(dbStudents, parentId, options = {}) {
  const verifiedOnly = Boolean(options.verifiedOnly);
  const childrenWhere = verifiedOnly
    ? "WHERE ps.parent_profile_id = ? AND ps.verification_status = 'VERIFIED'"
    : 'WHERE ps.parent_profile_id = ?';

  const [parentRes, childrenRes] = await dbStudents.batch([
    dbStudents
      .prepare(
        `SELECT id, user_id, full_name, phone_normalized, email, relationship_type, created_at
         FROM parent_profiles
         WHERE id = ?
         LIMIT 1`
      )
      .bind(parentId),
    dbStudents
      .prepare(
        `SELECT
           ps.id AS link_id,
           ps.student_id,
           ps.is_primary,
           ps.verification_status,
           ps.created_at AS linked_at,
           s.admission_number,
           s.full_name,
           s.lifecycle_status,
           s.photo_file_id
         FROM parent_students ps
         INNER JOIN students s ON s.id = ps.student_id
         ${childrenWhere}
         ORDER BY ps.is_primary DESC, s.full_name ASC`
      )
      .bind(parentId),
  ]);

  const parent = mapParentRow(parentRes.results?.[0]);
  if (!parent) {
    return null;
  }

  return {
    ...parent,
    children: (childrenRes.results || []).map((c) => ({
      linkId: c.link_id,
      studentId: c.student_id,
      admissionNumber: c.admission_number,
      fullName: c.full_name,
      lifecycleStatus: c.lifecycle_status,
      photoFileId: c.photo_file_id ?? null,
      isPrimary: c.is_primary === 1,
      verificationStatus: c.verification_status,
      linkedAt: c.linked_at,
    })),
  };
}

/**
 * List parent profiles with bounded pagination and optional search.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {{ search?: string, limit: number, offset: number }} filters
 */
export async function listParentsPaginated(dbStudents, { search, limit, offset }) {
  const where = [];
  const params = [];
  if (search) {
    where.push("(full_name LIKE ? ESCAPE '\\' OR phone_normalized LIKE ? ESCAPE '\\')");
    const like = `%${escapeLikePattern(search)}%`;
    params.push(like, like);
  }
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [countRes, rowsRes] = await dbStudents.batch([
    dbStudents.prepare(`SELECT COUNT(*) AS total FROM parent_profiles ${clause}`).bind(...params),
    dbStudents
      .prepare(
        `SELECT id, user_id, full_name, phone_normalized, email, relationship_type, created_at,
                (SELECT COUNT(*) FROM parent_students ps WHERE ps.parent_profile_id = parent_profiles.id) AS linked_children_count
         FROM parent_profiles
         ${clause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset),
  ]);
  return {
    total: Number(countRes.results[0]?.total ?? 0),
    parents: (rowsRes.results || []).map(mapParentRow),
  };
}

/**
 * List `VERIFIED` linked children for an authenticated parent (`GET /api/v1/parents/my-children`).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {string} parentProfileId
 */
export async function listVerifiedChildrenForParent(dbStudents, parentProfileId) {
  const { results } = await dbStudents
    .prepare(
      `SELECT
         ps.id AS link_id,
         ps.student_id,
         ps.is_primary,
         ps.verification_status,
         s.admission_number,
         s.full_name,
         s.date_of_birth,
         s.gender,
         s.photo_file_id,
         s.lifecycle_status,
         e.class_id AS active_class_id
       FROM parent_students ps
       INNER JOIN students s ON s.id = ps.student_id
       LEFT JOIN enrollments e
         ON e.student_id = s.id
        AND e.enrollment_status = 'ACTIVE'
       WHERE ps.parent_profile_id = ?
         AND ps.verification_status = 'VERIFIED'
       ORDER BY ps.is_primary DESC, s.full_name ASC`
    )
    .bind(parentProfileId)
    .all();

  return (results || []).map((row) => ({
    linkId: row.link_id,
    studentId: row.student_id,
    admissionNumber: row.admission_number,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    gender: row.gender,
    photoFileId: row.photo_file_id ?? null,
    lifecycleStatus: row.lifecycle_status,
    classId: row.active_class_id ?? null,
    isPrimary: row.is_primary === 1,
    verificationStatus: row.verification_status,
  }));
}

export async function createParentBatch(dbStudents, { parent, auditStatement }) {
  return await dbStudents.batch([
    dbStudents
      .prepare(
        `INSERT INTO parent_profiles (
          id, user_id, full_name, phone_normalized, email, relationship_type, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        parent.id,
        parent.userId,
        parent.fullName,
        parent.phoneNormalized,
        parent.email ?? null,
        parent.relationshipType,
        parent.createdAt
      ),
    auditStatement,
  ]);
}

export async function updateParentBatch(dbStudents, { parentId, fields, auditStatement }) {
  const columnMap = {
    fullName: 'full_name',
    phoneNormalized: 'phone_normalized',
    email: 'email',
    relationshipType: 'relationship_type',
  };

  const sets = [];
  const params = [];
  for (const [key, col] of Object.entries(columnMap)) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      sets.push(`${col} = ?`);
      params.push(fields[key] ?? null);
    }
  }
  params.push(parentId);

  return await dbStudents.batch([
    dbStudents.prepare(`UPDATE parent_profiles SET ${sets.join(', ')} WHERE id = ?`).bind(...params),
    auditStatement,
  ]);
}

export async function linkParentStudentBatch(dbStudents, { link, auditStatement }) {
  const statements = [];
  if (link.isPrimaryInt === 1) {
    statements.push(
      dbStudents
        .prepare('UPDATE parent_students SET is_primary = 0 WHERE student_id = ? AND is_primary = 1')
        .bind(link.studentId)
    );
  }
  statements.push(
    dbStudents
      .prepare(
        `INSERT INTO parent_students (
          id, parent_profile_id, student_id, is_primary, verification_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        link.id,
        link.parentProfileId,
        link.studentId,
        link.isPrimaryInt,
        link.verificationStatus,
        link.createdAt
      ),
    auditStatement
  );
  return await dbStudents.batch(statements);
}

export async function unlinkParentStudentBatch(dbStudents, { parentProfileId, studentId, auditStatement }) {
  return await dbStudents.batch([
    dbStudents
      .prepare('DELETE FROM parent_students WHERE parent_profile_id = ? AND student_id = ?')
      .bind(parentProfileId, studentId),
    auditStatement,
  ]);
}

export async function updateParentStudentLinkBatch(
  dbStudents,
  { parentProfileId, studentId, isPrimaryInt, verificationStatus, auditStatement }
) {
  const statements = [];
  if (isPrimaryInt === 1) {
    statements.push(
      dbStudents
        .prepare(
          `UPDATE parent_students
           SET is_primary = 0
           WHERE student_id = ? AND parent_profile_id != ? AND is_primary = 1`
        )
        .bind(studentId, parentProfileId)
    );
  }
  statements.push(
    dbStudents
      .prepare(
        `UPDATE parent_students
         SET is_primary = ?, verification_status = ?
         WHERE parent_profile_id = ? AND student_id = ?`
      )
      .bind(isPrimaryInt, verificationStatus, parentProfileId, studentId),
    auditStatement
  );
  return await dbStudents.batch(statements);
}

export async function deleteParentBatch(dbStudents, { parentId, auditStatement }) {
  return await dbStudents.batch([
    dbStudents.prepare('DELETE FROM parent_students WHERE parent_profile_id = ?').bind(parentId),
    dbStudents.prepare('DELETE FROM parent_profiles WHERE id = ?').bind(parentId),
    auditStatement,
  ]);
}
