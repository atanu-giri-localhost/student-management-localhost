/**
 * Direct Cloudflare D1 (`DB_STUDENTS`) repository for `students`, `enrollments`, and student links.
 */

function mapStudentRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id ?? null,
    admissionNumber: row.admission_number,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    gender: row.gender,
    bloodGroup: row.blood_group ?? null,
    photoFileId: row.photo_file_id ?? null,
    contactPhone: row.contact_phone ?? null,
    residentialAddress: row.residential_address ?? null,
    emergencyContactName: row.emergency_contact_name,
    emergencyContactPhone: row.emergency_contact_phone,
    lifecycleStatus: row.lifecycle_status,
    admissionDate: row.admission_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by ?? null,
  };
}

/**
 * Check whether a `VERIFIED` `parent_students` link exists between `parentProfileId` and `studentId`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {string} parentProfileId
 * @param {string} studentId
 * @returns {Promise<boolean>}
 */
export async function hasVerifiedParentLink(dbStudents, parentProfileId, studentId) {
  const row = await dbStudents
    .prepare(
      `SELECT 1 AS ok
       FROM parent_students
       WHERE parent_profile_id = ?
         AND student_id = ?
         AND verification_status = 'VERIFIED'
       LIMIT 1`
    )
    .bind(parentProfileId, studentId)
    .first();

  return row?.ok === 1;
}

/**
 * List students with bounded pagination, search, and lifecycle filtering.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {{ search?: string, lifecycleStatus?: string, gender?: string, bloodGroup?: string, limit: number, offset: number }} filters
 */
export async function listStudentsPaginated(dbStudents, filters) {
  const where = [];
  const params = [];

  if (filters.lifecycleStatus) {
    where.push('lifecycle_status = ?');
    params.push(filters.lifecycleStatus);
  }
  if (filters.gender) {
    where.push('gender = ?');
    params.push(filters.gender);
  }
  if (filters.bloodGroup) {
    where.push('blood_group = ?');
    params.push(filters.bloodGroup);
  }
  if (filters.search) {
    const term = `%${filters.search}%`;
    where.push(`(full_name LIKE ?)`);
    params.push(term);
  }

  const enrollmentClauses = [];
  if (filters.classId) {
    enrollmentClauses.push('e.class_id = ?');
  }
  if (filters.academicSessionId) {
    enrollmentClauses.push('e.academic_session_id = ?');
  }
  if (filters.rollNumber) {
    enrollmentClauses.push('e.roll_number = ?');
  }
  if (enrollmentClauses.length > 0) {
    const enrollmentParams = [];
    if (filters.classId) enrollmentParams.push(filters.classId);
    if (filters.academicSessionId) enrollmentParams.push(filters.academicSessionId);
    if (filters.rollNumber) enrollmentParams.push(filters.rollNumber);
    where.push(
      `EXISTS (
         SELECT 1 FROM enrollments e
         WHERE e.student_id = students.id
           AND e.enrollment_status = 'ACTIVE'
           AND ${enrollmentClauses.join(' AND ')}
       )`
    );
    params.push(...enrollmentParams);
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRes, rowsRes] = await dbStudents.batch([
    dbStudents.prepare(`SELECT COUNT(*) AS total FROM students ${clause}`).bind(...params),
    dbStudents
      .prepare(
        `SELECT
           id, user_id, admission_number, full_name, date_of_birth, gender,
           blood_group, photo_file_id, contact_phone, residential_address,
           emergency_contact_name, emergency_contact_phone, lifecycle_status,
           admission_date, created_at, updated_at
         FROM students
         ${clause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, filters.limit, filters.offset),
  ]);

  const students = (rowsRes.results || []).map(mapStudentRow);

  await attachActiveEnrollment(dbStudents, students);

  return {
    total: Number(countRes.results[0]?.total ?? 0),
    students,
  };
}

/**
 * Hydrate each student with their active enrollment's `classId` and `rollNumber`
 * using a single bounded `IN (...)` query (page size is capped at 100).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {Array<Record<string, unknown>>} students
 */
async function attachActiveEnrollment(dbStudents, students) {
  if (!Array.isArray(students) || students.length === 0) return;

  const results = [];
  const studentIds = students.map((s) => s.id);
  for (let i = 0; i < studentIds.length; i += 90) {
    const chunk = studentIds.slice(i, i + 90);
    const placeholders = chunk.map(() => '?').join(', ');
    const chunkRes = await dbStudents
      .prepare(
        `SELECT student_id, class_id, roll_number
         FROM enrollments
         WHERE student_id IN (${placeholders})
           AND enrollment_status = 'ACTIVE'`
      )
      .bind(...chunk)
      .all();
    if (Array.isArray(chunkRes?.results)) {
      results.push(...chunkRes.results);
    }
  }

  const byStudent = new Map();
  for (const row of results || []) {
    if (!byStudent.has(row.student_id)) {
      byStudent.set(row.student_id, row);
    }
  }

  for (const student of students) {
    const enrollment = byStudent.get(student.id);
    student.classId = enrollment?.class_id ?? null;
    student.rollNumber = enrollment?.roll_number ?? null;
  }
}

/**
 * Fetch a student by ID along with session-scoped `enrollments` and `parent_students` links.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {string} studentId
 */
export async function findStudentById(dbStudents, studentId) {
  const [studentRow, enrollmentsRes, parentsRes] = await dbStudents.batch([
    dbStudents
      .prepare(
        `SELECT
           id, user_id, admission_number, full_name, date_of_birth, gender,
           blood_group, photo_file_id, contact_phone, residential_address,
           emergency_contact_name, emergency_contact_phone, lifecycle_status,
           admission_date, created_at, updated_at, updated_by
         FROM students
         WHERE id = ?
         LIMIT 1`
      )
      .bind(studentId),
    dbStudents
      .prepare(
        `SELECT
           id, academic_session_id, class_id, roll_number,
           enrollment_status, start_date, end_date, created_at
         FROM enrollments
         WHERE student_id = ?
         ORDER BY start_date DESC`
      )
      .bind(studentId),
    dbStudents
      .prepare(
        `SELECT
           ps.id AS link_id,
           ps.parent_profile_id,
           ps.is_primary,
           ps.verification_status,
           pp.full_name,
           pp.phone_normalized,
           pp.relationship_type
         FROM parent_students ps
         INNER JOIN parent_profiles pp ON pp.id = ps.parent_profile_id
         WHERE ps.student_id = ?
         ORDER BY ps.is_primary DESC, ps.created_at ASC`
      )
      .bind(studentId),
  ]);

  const student = mapStudentRow(studentRow.results?.[0]);
  if (!student) {
    return null;
  }

  return {
    ...student,
    enrollments: (enrollmentsRes.results || []).map((e) => ({
      id: e.id,
      academicSessionId: e.academic_session_id,
      classId: e.class_id,
      rollNumber: e.roll_number ?? null,
      enrollmentStatus: e.enrollment_status,
      startDate: e.start_date,
      endDate: e.end_date ?? null,
      createdAt: e.created_at,
    })),
    guardians: (parentsRes.results || []).map((g) => ({
      linkId: g.link_id,
      parentProfileId: g.parent_profile_id,
      fullName: g.full_name,
      phoneNormalized: g.phone_normalized,
      relationshipType: g.relationship_type,
      isPrimary: g.is_primary === 1,
      verificationStatus: g.verification_status,
    })),
  };
}

/**
 * Atomically insert a student record in `DB_STUDENTS`.
 */
export async function createStudentBatch(dbStudents, { student, auditStatement }) {
  return await dbStudents.batch([
    dbStudents
      .prepare(
        `INSERT INTO students (
          id, user_id, admission_number, full_name, date_of_birth, gender,
          blood_group, photo_file_id, contact_phone, residential_address,
          emergency_contact_name, emergency_contact_phone, lifecycle_status,
          admission_date, created_at, updated_at, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        student.id,
        student.userId ?? null,
        student.admissionNumber,
        student.fullName,
        student.dateOfBirth,
        student.gender,
        student.bloodGroup ?? null,
        student.photoFileId ?? null,
        student.contactPhone ?? null,
        student.residentialAddress ?? null,
        student.emergencyContactName,
        student.emergencyContactPhone,
        student.lifecycleStatus,
        student.admissionDate,
        student.createdAt,
        student.updatedAt,
        student.updatedBy ?? null
      ),
    auditStatement,
  ]);
}

/**
 * Atomically update student fields in `DB_STUDENTS`.
 */
export async function updateStudentBatch(dbStudents, { studentId, fields, nowIso, actorUserId, auditStatement }) {
  const columnMap = {
    userId: 'user_id',
    fullName: 'full_name',
    dateOfBirth: 'date_of_birth',
    gender: 'gender',
    bloodGroup: 'blood_group',
    photoFileId: 'photo_file_id',
    contactPhone: 'contact_phone',
    residentialAddress: 'residential_address',
    emergencyContactName: 'emergency_contact_name',
    emergencyContactPhone: 'emergency_contact_phone',
    lifecycleStatus: 'lifecycle_status',
  };

  const sets = ['updated_at = ?'];
  const params = [nowIso];

  if (actorUserId) {
    sets.push('updated_by = ?');
    params.push(actorUserId);
  }

  for (const [key, col] of Object.entries(columnMap)) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      sets.push(`${col} = ?`);
      params.push(fields[key] ?? null);
    }
  }
  params.push(studentId);

  return await dbStudents.batch([
    dbStudents.prepare(`UPDATE students SET ${sets.join(', ')} WHERE id = ?`).bind(...params),
    auditStatement,
  ]);
}

// ---------------------------------------------------------------------------
// Enrollments (session-scoped)
// ---------------------------------------------------------------------------

function mapEnrollmentRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    studentId: row.student_id,
    academicSessionId: row.academic_session_id,
    classId: row.class_id,
    rollNumber: row.roll_number ?? null,
    enrollmentStatus: row.enrollment_status,
    startDate: row.start_date,
    endDate: row.end_date ?? null,
    createdAt: row.created_at,
  };
}

/**
 * List enrollments with bounded pagination and optional filters.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {{ studentId?: string, academicSessionId?: string, classId?: string, enrollmentStatus?: string, limit: number, offset: number }} filters
 */
export async function listEnrollmentsPaginated(dbStudents, filters) {
  const where = [];
  const params = [];

  if (filters.studentId) {
    where.push('student_id = ?');
    params.push(filters.studentId);
  }
  if (filters.academicSessionId) {
    where.push('academic_session_id = ?');
    params.push(filters.academicSessionId);
  }
  if (filters.classId) {
    where.push('class_id = ?');
    params.push(filters.classId);
  }
  if (filters.enrollmentStatus) {
    where.push('enrollment_status = ?');
    params.push(filters.enrollmentStatus);
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRes, rowsRes] = await dbStudents.batch([
    dbStudents.prepare(`SELECT COUNT(*) AS total FROM enrollments ${clause}`).bind(...params),
    dbStudents
      .prepare(
        `SELECT
           id, student_id, academic_session_id, class_id, roll_number,
           enrollment_status, start_date, end_date, created_at
         FROM enrollments
         ${clause}
         ORDER BY start_date DESC, created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, filters.limit, filters.offset),
  ]);

  return {
    total: Number(countRes.results[0]?.total ?? 0),
    enrollments: (rowsRes.results || []).map(mapEnrollmentRow),
  };
}

/**
 * Fetch a single enrollment by ID.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {string} enrollmentId
 */
export async function findEnrollmentById(dbStudents, enrollmentId) {
  const row = await dbStudents
    .prepare(
      `SELECT
         id, student_id, academic_session_id, class_id, roll_number,
         enrollment_status, start_date, end_date, created_at
       FROM enrollments
       WHERE id = ?
       LIMIT 1`
    )
    .bind(enrollmentId)
    .first();
  return mapEnrollmentRow(row);
}

/**
 * Atomically insert an enrollment in `DB_STUDENTS`.
 */
export async function createEnrollmentBatch(dbStudents, { enrollment, auditStatement }) {
  return await dbStudents.batch([
    dbStudents
      .prepare(
        `INSERT INTO enrollments (
           id, student_id, academic_session_id, class_id, roll_number,
           enrollment_status, start_date, end_date, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        enrollment.id,
        enrollment.studentId,
        enrollment.academicSessionId,
        enrollment.classId,
        enrollment.rollNumber ?? null,
        enrollment.enrollmentStatus,
        enrollment.startDate,
        enrollment.endDate ?? null,
        enrollment.createdAt
      ),
    auditStatement,
  ]);
}

/**
 * Atomically close the current enrollment and open a new session enrollment (promotion).
 */
export async function promoteEnrollmentBatch(dbStudents, { enrollmentId, closeStatus, newEnrollment, auditStatement }) {
  return await dbStudents.batch([
    dbStudents
      .prepare(
        `UPDATE enrollments
         SET enrollment_status = ?, end_date = ?
         WHERE id = ?`
      )
      .bind(closeStatus, newEnrollment.startDate, enrollmentId),
    dbStudents
      .prepare(
        `INSERT INTO enrollments (
           id, student_id, academic_session_id, class_id, roll_number,
           enrollment_status, start_date, end_date, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        newEnrollment.id,
        newEnrollment.studentId,
        newEnrollment.academicSessionId,
        newEnrollment.classId,
        newEnrollment.rollNumber ?? null,
        newEnrollment.enrollmentStatus,
        newEnrollment.startDate,
        newEnrollment.endDate ?? null,
        newEnrollment.createdAt
      ),
    auditStatement,
  ]);
}

/**
 * Atomically close multiple source enrollments and create new ACTIVE target-session
 * enrollments with updated class/roll numbers, chunked within D1 batch limits.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {Array<{ enrollmentId: string, closeStatus: string, newEnrollment: object, auditStatement: object }>} operations
 */
export async function bulkPromoteEnrollmentsBatch(dbStudents, operations) {
  const CHUNK_ITEMS = 80; // 80 * 3 = 240 statements per D1 batch
  for (let i = 0; i < operations.length; i += CHUNK_ITEMS) {
    const chunk = operations.slice(i, i + CHUNK_ITEMS);
    const statements = [];
    for (const op of chunk) {
      statements.push(
        dbStudents
          .prepare(
            `UPDATE enrollments
             SET enrollment_status = ?, end_date = ?
             WHERE id = ? AND enrollment_status = 'ACTIVE'`
          )
          .bind(op.closeStatus, op.newEnrollment.startDate, op.enrollmentId),
        dbStudents
          .prepare(
            `INSERT INTO enrollments (
               id, student_id, academic_session_id, class_id, roll_number,
               enrollment_status, start_date, end_date, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            op.newEnrollment.id,
            op.newEnrollment.studentId,
            op.newEnrollment.academicSessionId,
            op.newEnrollment.classId,
            op.newEnrollment.rollNumber,
            op.newEnrollment.enrollmentStatus,
            op.newEnrollment.startDate,
            op.newEnrollment.endDate ?? null,
            op.newEnrollment.createdAt
          ),
        op.auditStatement
      );
    }
    await dbStudents.batch(statements);
  }
}

/** Count students by their class in one academic session and their current lifecycle status. */
export async function getClassStrengthBySession(dbStudents, academicSessionId) {
  const { results } = await dbStudents.prepare(
    `SELECT e.class_id, s.lifecycle_status, COUNT(*) AS total
     FROM enrollments e
     INNER JOIN students s ON s.id = e.student_id
     WHERE e.academic_session_id = ?
     GROUP BY e.class_id, s.lifecycle_status`
  ).bind(academicSessionId).all();
  return results.map((row) => ({ classId: row.class_id, status: row.lifecycle_status, total: row.total }));
}
