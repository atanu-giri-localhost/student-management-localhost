/**
 * Direct Cloudflare D1 (`DB_PERFORMANCE`) repository for `school_results`
 * and `school_result_subjects`.
 */

export const MAX_IN_PARAMS = 85;
const MAX_SCOPED_CHUNK_PARAMS = 40;

function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function buildPlaceholders(count) {
  return Array.from({ length: count }, () => '?').join(', ');
}

function chunkArray(items, size = MAX_IN_PARAMS) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function mapSchoolResultRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    academicSessionId: row.academic_session_id,
    classId: row.class_id,
    enrollmentId: row.enrollment_id,
    studentId: row.student_id,
    schoolName: row.school_name ?? null,
    examName: row.exam_name,
    termType: row.term_type,
    examDate: row.exam_date ?? null,
    totalObtained: Number(row.total_obtained),
    totalMax: Number(row.total_max),
    percentage: Number(row.percentage),
    gradeLabel: row.grade_label ?? null,
    remarks: row.remarks ?? null,
    recordedByUserId: row.recorded_by_user_id,
    updatedByUserId: row.updated_by_user_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSchoolResultSubjectRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    schoolResultId: row.school_result_id,
    subjectName: row.subject_name,
    marksObtained:
      row.marks_obtained === null || row.marks_obtained === undefined
        ? null
        : Number(row.marks_obtained),
    maxMarks: Number(row.max_marks),
    isAbsent: row.is_absent === 1,
    remarks: row.remarks ?? null,
  };
}

/**
 * Batch-load subject breakdowns for a list of `school_results.id` values.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string[]} schoolResultIds
 * @returns {Promise<Map<string, Array<Record<string, any>>>>}
 */
export async function listSchoolResultSubjectsByResultIds(dbPerformance, schoolResultIds) {
  const uniqueIds = [...new Set((schoolResultIds || []).filter(Boolean))];
  const map = new Map();
  if (uniqueIds.length === 0) {
    return map;
  }

  const statements = chunkArray(uniqueIds, MAX_IN_PARAMS).map((chunk) =>
    dbPerformance
      .prepare(
        `SELECT id, school_result_id, subject_name, marks_obtained, max_marks, is_absent, remarks
         FROM school_result_subjects
         WHERE school_result_id IN (${buildPlaceholders(chunk.length)})
         ORDER BY subject_name COLLATE NOCASE ASC`
      )
      .bind(...chunk)
  );

  const batchResults = await dbPerformance.batch(statements);
  for (const res of batchResults) {
    for (const row of res.results || []) {
      const mapped = mapSchoolResultSubjectRow(row);
      if (!map.has(mapped.schoolResultId)) {
        map.set(mapped.schoolResultId, []);
      }
      map.get(mapped.schoolResultId).push(mapped);
    }
  }

  return map;
}

/**
 * Fetch a single `school_results` record with its subject breakdown.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} schoolResultId
 */
export async function findSchoolResultById(dbPerformance, schoolResultId) {
  const [resultRes, subjectsRes] = await dbPerformance.batch([
    dbPerformance
      .prepare(
        `SELECT
           id, academic_session_id, class_id, enrollment_id, student_id,
           school_name, exam_name, term_type, exam_date, total_obtained,
           total_max, percentage, grade_label, remarks,
           recorded_by_user_id, updated_by_user_id, created_at, updated_at
         FROM school_results
         WHERE id = ?
         LIMIT 1`
      )
      .bind(schoolResultId),
    dbPerformance
      .prepare(
        `SELECT id, school_result_id, subject_name, marks_obtained, max_marks, is_absent, remarks
         FROM school_result_subjects
         WHERE school_result_id = ?
         ORDER BY subject_name COLLATE NOCASE ASC`
      )
      .bind(schoolResultId),
  ]);

  const result = mapSchoolResultRow(resultRes.results?.[0]);
  if (!result) {
    return null;
  }

  return {
    ...result,
    subjects: (subjectsRes.results || []).map(mapSchoolResultSubjectRow),
  };
}

function buildFilterClauses({
  academicSessionId,
  classId,
  classChunk,
  studentId,
  studentChunk,
  termType,
  search,
  searchMatchedStudentIds,
}) {
  const where = [];
  const params = [];

  if (academicSessionId) {
    where.push('academic_session_id = ?');
    params.push(academicSessionId);
  }
  if (classId) {
    where.push('class_id = ?');
    params.push(classId);
  }
  if (Array.isArray(classChunk)) {
    where.push(`class_id IN (${buildPlaceholders(classChunk.length)})`);
    params.push(...classChunk);
  }
  if (studentId) {
    where.push('student_id = ?');
    params.push(studentId);
  }
  if (Array.isArray(studentChunk)) {
    where.push(`student_id IN (${buildPlaceholders(studentChunk.length)})`);
    params.push(...studentChunk);
  }
  if (termType) {
    where.push('term_type = ?');
    params.push(termType);
  }
  if (search) {
    const likePattern = `%${escapeLikePattern(search)}%`;
    const matchedIds = Array.isArray(searchMatchedStudentIds)
      ? searchMatchedStudentIds.slice(0, MAX_SCOPED_CHUNK_PARAMS)
      : [];
    if (matchedIds.length > 0) {
      where.push(
        `(exam_name LIKE ? ESCAPE '\\' OR school_name LIKE ? ESCAPE '\\' OR student_id IN (${buildPlaceholders(matchedIds.length)}))`
      );
      params.push(likePattern, likePattern, ...matchedIds);
    } else {
      where.push("(exam_name LIKE ? ESCAPE '\\' OR school_name LIKE ? ESCAPE '\\')");
      params.push(likePattern, likePattern);
    }
  }

  return {
    clause: where.length > 0 ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

/**
 * List `school_results` with bounded pagination, scope filtering, and attached subjects.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{
 *   academicSessionId?: string,
 *   classId?: string,
 *   classIds?: string[],
 *   studentId?: string,
 *   studentIds?: string[],
 *   termType?: string,
 *   search?: string,
 *   searchMatchedStudentIds?: string[],
 *   limit: number,
 *   offset: number,
 * }} filters
 */
export async function listSchoolResultsPaginated(dbPerformance, filters) {
  const scopedClassIds = Array.isArray(filters.classIds)
    ? [...new Set(filters.classIds.filter(Boolean))]
    : null;
  const scopedStudentIds = Array.isArray(filters.studentIds)
    ? [...new Set(filters.studentIds.filter(Boolean))]
    : null;

  if (scopedClassIds && scopedClassIds.length === 0) {
    return { total: 0, results: [] };
  }
  if (scopedStudentIds && scopedStudentIds.length === 0) {
    return { total: 0, results: [] };
  }
  if (filters.classId && scopedClassIds && !scopedClassIds.includes(filters.classId)) {
    return { total: 0, results: [] };
  }
  if (filters.studentId && scopedStudentIds && !scopedStudentIds.includes(filters.studentId)) {
    return { total: 0, results: [] };
  }

  const classChunks =
    !filters.classId && scopedClassIds
      ? chunkArray(scopedClassIds, MAX_SCOPED_CHUNK_PARAMS)
      : [null];
  const studentChunks =
    !filters.studentId && scopedStudentIds
      ? chunkArray(scopedStudentIds, MAX_SCOPED_CHUNK_PARAMS)
      : [null];

  let total = 0;
  let pageRows = [];

  if (classChunks.length === 1 && studentChunks.length === 1) {
    const { clause, params } = buildFilterClauses({
      academicSessionId: filters.academicSessionId,
      classId: filters.classId,
      classChunk: classChunks[0],
      studentId: filters.studentId,
      studentChunk: studentChunks[0],
      termType: filters.termType,
      search: filters.search,
      searchMatchedStudentIds: filters.searchMatchedStudentIds,
    });

    const [countRes, rowsRes] = await dbPerformance.batch([
      dbPerformance.prepare(`SELECT COUNT(*) AS total FROM school_results ${clause}`).bind(...params),
      dbPerformance
        .prepare(
          `SELECT
             id, academic_session_id, class_id, enrollment_id, student_id,
             school_name, exam_name, term_type, exam_date, total_obtained,
             total_max, percentage, grade_label, remarks,
             recorded_by_user_id, updated_by_user_id, created_at, updated_at
           FROM school_results
           ${clause}
           ORDER BY created_at DESC, id DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...params, filters.limit, filters.offset),
    ]);

    total = Number(countRes.results[0]?.total ?? 0);
    pageRows = (rowsRes.results || []).map(mapSchoolResultRow);
  } else {
    const statements = [];
    for (const classChunk of classChunks) {
      for (const studentChunk of studentChunks) {
        const { clause, params } = buildFilterClauses({
          academicSessionId: filters.academicSessionId,
          classId: filters.classId,
          classChunk,
          studentId: filters.studentId,
          studentChunk,
          termType: filters.termType,
          search: filters.search,
          searchMatchedStudentIds: filters.searchMatchedStudentIds,
        });
        statements.push(
          dbPerformance
            .prepare(
              `SELECT
                 id, academic_session_id, class_id, enrollment_id, student_id,
                 school_name, exam_name, term_type, exam_date, total_obtained,
                 total_max, percentage, grade_label, remarks,
                 recorded_by_user_id, updated_by_user_id, created_at, updated_at
               FROM school_results
               ${clause}`
            )
            .bind(...params)
        );
      }
    }

    const seen = new Set();
    const merged = [];
    for (let i = 0; i < statements.length; i += 50) {
      const batchResults = await dbPerformance.batch(statements.slice(i, i + 50));
      for (const res of batchResults) {
        for (const row of res.results || []) {
          if (seen.has(row.id)) continue;
          seen.add(row.id);
          merged.push(mapSchoolResultRow(row));
        }
      }
    }

    merged.sort(
      (a, b) =>
        String(b.createdAt).localeCompare(String(a.createdAt)) ||
        String(b.id).localeCompare(String(a.id))
    );
    total = merged.length;
    pageRows = merged.slice(filters.offset, filters.offset + filters.limit);
  }

  if (pageRows.length === 0) {
    return { total, results: [] };
  }

  const subjectsByResultId = await listSchoolResultSubjectsByResultIds(
    dbPerformance,
    pageRows.map((row) => row.id)
  );

  return {
    total,
    results: pageRows.map((row) => ({
      ...row,
      subjects: subjectsByResultId.get(row.id) || [],
    })),
  };
}

/**
 * Atomically insert a `school_results` header, its `school_result_subjects` rows,
 * and an `audit_outbox` record in one `DB_PERFORMANCE.batch([...])`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ result: Record<string, any>, subjects: Array<Record<string, any>>, auditStatement: unknown }} payload
 */
export async function createSchoolResultBatch(dbPerformance, { result, subjects, auditStatement }) {
  const statements = [
    dbPerformance
      .prepare(
        `INSERT INTO school_results (
           id, academic_session_id, class_id, enrollment_id, student_id,
           school_name, exam_name, term_type, exam_date, total_obtained,
           total_max, percentage, grade_label, remarks,
           recorded_by_user_id, updated_by_user_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        result.id,
        result.academicSessionId,
        result.classId,
        result.enrollmentId,
        result.studentId,
        result.schoolName ?? null,
        result.examName,
        result.termType,
        result.examDate ?? null,
        result.totalObtained,
        result.totalMax,
        result.percentage,
        result.gradeLabel ?? null,
        result.remarks ?? null,
        result.recordedByUserId,
        result.updatedByUserId ?? null,
        result.createdAt,
        result.updatedAt
      ),
    ...subjects.map((subject) =>
      dbPerformance
        .prepare(
          `INSERT INTO school_result_subjects (
             id, school_result_id, subject_name, marks_obtained, max_marks, is_absent, remarks
           ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          subject.id,
          result.id,
          subject.subjectName,
          subject.marksObtained ?? null,
          subject.maxMarks,
          subject.isAbsent,
          subject.remarks ?? null
        )
    ),
    auditStatement,
  ];

  return await dbPerformance.batch(statements);
}

/**
 * Atomically update a `school_results` header, optionally replace all its
 * `school_result_subjects` rows, and record an `audit_outbox` entry.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{
 *   schoolResultId: string,
 *   fields: Record<string, any>,
 *   replaceSubjects: Array<Record<string, any>> | null,
 *   auditStatement: unknown,
 * }} payload
 */
export async function updateSchoolResultBatch(
  dbPerformance,
  { schoolResultId, fields, replaceSubjects, auditStatement }
) {
  const columnMap = {
    schoolName: 'school_name',
    examName: 'exam_name',
    termType: 'term_type',
    examDate: 'exam_date',
    totalObtained: 'total_obtained',
    totalMax: 'total_max',
    percentage: 'percentage',
    gradeLabel: 'grade_label',
    remarks: 'remarks',
    updatedByUserId: 'updated_by_user_id',
    updatedAt: 'updated_at',
  };

  const sets = [];
  const params = [];
  for (const [key, column] of Object.entries(columnMap)) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      sets.push(`${column} = ?`);
      params.push(fields[key] ?? null);
    }
  }
  params.push(schoolResultId);

  const statements = [
    dbPerformance
      .prepare(`UPDATE school_results SET ${sets.join(', ')} WHERE id = ?`)
      .bind(...params),
  ];

  if (Array.isArray(replaceSubjects)) {
    statements.push(
      dbPerformance
        .prepare('DELETE FROM school_result_subjects WHERE school_result_id = ?')
        .bind(schoolResultId),
      ...replaceSubjects.map((subject) =>
        dbPerformance
          .prepare(
            `INSERT INTO school_result_subjects (
               id, school_result_id, subject_name, marks_obtained, max_marks, is_absent, remarks
             ) VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            subject.id,
            schoolResultId,
            subject.subjectName,
            subject.marksObtained ?? null,
            subject.maxMarks,
            subject.isAbsent,
            subject.remarks ?? null
          )
      )
    );
  }

  statements.push(auditStatement);

  return await dbPerformance.batch(statements);
}

/**
 * Atomically delete `school_result_subjects` BEFORE `school_results`
 * (FK is `ON DELETE RESTRICT`), plus an `audit_outbox` `DELETE` entry.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ schoolResultId: string, auditStatement: unknown }} payload
 */
export async function deleteSchoolResultBatch(dbPerformance, { schoolResultId, auditStatement }) {
  return await dbPerformance.batch([
    dbPerformance
      .prepare('DELETE FROM school_result_subjects WHERE school_result_id = ?')
      .bind(schoolResultId),
    dbPerformance.prepare('DELETE FROM school_results WHERE id = ?').bind(schoolResultId),
    auditStatement,
  ]);
}
