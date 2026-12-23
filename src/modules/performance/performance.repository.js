/**
 * Direct Cloudflare D1 (`DB_PERFORMANCE`) repository for examinations, exam subjects,
 * exam marks, performance records, and grading scales.
 */

const MAX_IN_PARAMS = 85;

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

function mapExaminationRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    academicSessionId: row.academic_session_id,
    classId: row.class_id ?? null,
    name: row.name,
    examType: row.exam_type,
    startDate: row.start_date,
    endDate: row.end_date,
    isPublished: row.is_published === 1,
    createdByUserId: row.created_by_user_id ?? null,
    createdAt: row.created_at,
  };
}

function mapExamSubjectRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    examinationId: row.examination_id,
    classId: row.class_id,
    subjectId: row.subject_id,
    examDate: row.exam_date,
    maxMarks: Number(row.max_marks),
    passingMarks: Number(row.passing_marks),
  };
}

function mapExamMarkRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    examSubjectId: row.exam_subject_id,
    enrollmentId: row.enrollment_id,
    marksObtained: row.marks_obtained === null || row.marks_obtained === undefined ? null : Number(row.marks_obtained),
    isAbsent: row.is_absent === 1,
    remarks: row.remarks ?? null,
    enteredByTeacherId: row.entered_by_teacher_id ?? null,
    createdAt: row.created_at,
  };
}

function mapPerformanceRecordRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    enrollmentId: row.enrollment_id,
    teacherProfileId: row.teacher_profile_id,
    subjectId: row.subject_id ?? null,
    evaluationDate: row.evaluation_date,
    category: row.category,
    marksObtained: row.marks_obtained === null || row.marks_obtained === undefined ? null : Number(row.marks_obtained),
    maxMarks: row.max_marks === null || row.max_marks === undefined ? null : Number(row.max_marks),
    remarks: row.remarks,
    createdAt: row.created_at,
  };
}

function mapGradingScaleRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    academicSessionId: row.academic_session_id ?? null,
    name: row.name,
    gradeLabel: row.grade_label,
    minPercentage: Number(row.min_percentage),
    maxPercentage: Number(row.max_percentage),
    gradePoint: row.grade_point === null || row.grade_point === undefined ? null : Number(row.grade_point),
    isPassing: row.is_passing === 1,
    effectiveFrom: row.effective_from,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
  };
}

// ---------------------------------------------------------------------------
// Examinations
// ---------------------------------------------------------------------------

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} examinationId
 */
export async function findExaminationById(dbPerformance, examinationId) {
  const row = await dbPerformance
    .prepare(
      `SELECT id, academic_session_id, class_id, name, exam_type, start_date, end_date, is_published, created_by_user_id, created_at
       FROM examinations
       WHERE id = ?
       LIMIT 1`
    )
    .bind(examinationId)
    .first();
  return mapExaminationRow(row);
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{
 *   academicSessionId?: string,
 *   classId?: string,
 *   examType?: string,
 *   isPublished?: boolean,
 *   teacherScope?: {
 *     activeSessionId: string | null,
 *     classTeacherClassIds?: string[],
 *     regularOnlyClassIds?: string[],
 *   } | null,
 *   limit: number,
 *   offset: number,
 * }} filters
 */
export async function listExaminationsPaginated(dbPerformance, filters) {
  const where = [];
  const params = [];

  if (filters.examType) {
    where.push('exam_type = ?');
    params.push(filters.examType);
  }
  if (typeof filters.isPublished === 'boolean') {
    where.push('is_published = ?');
    params.push(filters.isPublished ? 1 : 0);
  }

  const ts = filters.teacherScope ?? null;
  if (ts) {
    if (!ts.activeSessionId) {
      return { total: 0, examinations: [] };
    }
    if (filters.academicSessionId && filters.academicSessionId !== ts.activeSessionId) {
      return { total: 0, examinations: [] };
    }

    const ctIds = [...new Set((ts.classTeacherClassIds || []).filter(Boolean))];
    const regIds = [...new Set((ts.regularOnlyClassIds || []).filter(Boolean))];

    if (ctIds.length === 0 && regIds.length === 0) {
      return { total: 0, examinations: [] };
    }

    where.push('academic_session_id = ?');
    params.push(ts.activeSessionId);

    if (filters.classId) {
      if (ctIds.includes(filters.classId)) {
        where.push('class_id = ?');
        params.push(filters.classId);
      } else if (regIds.includes(filters.classId)) {
        where.push('is_published = 1');
        where.push(
          `(class_id = ? OR EXISTS (
             SELECT 1 FROM exam_subjects es
             WHERE es.examination_id = examinations.id
               AND es.class_id = ?
           ))`
        );
        params.push(filters.classId, filters.classId);
      } else {
        return { total: 0, examinations: [] };
      }
    } else if (ctIds.length > 0 && ctIds.length + 2 * regIds.length > 75) {
      // Bounded multi-query fallback if a teacher holds an unusually large number of classes.
      const baseClause = `WHERE ${where.join(' AND ')}`;
      const statements = [
        dbPerformance
          .prepare(
            `SELECT id, academic_session_id, class_id, name, exam_type, start_date, end_date, is_published, created_by_user_id, created_at
             FROM examinations
             ${baseClause} AND class_id IS NULL`
          )
          .bind(...params),
      ];
      for (const chunk of chunkArray(ctIds, 60)) {
        statements.push(
          dbPerformance
            .prepare(
              `SELECT id, academic_session_id, class_id, name, exam_type, start_date, end_date, is_published, created_by_user_id, created_at
               FROM examinations
               ${baseClause} AND class_id IN (${buildPlaceholders(chunk.length)})`
            )
            .bind(...params, ...chunk)
        );
      }
      for (const chunk of chunkArray(regIds, 30)) {
        const ph = buildPlaceholders(chunk.length);
        statements.push(
          dbPerformance
            .prepare(
              `SELECT id, academic_session_id, class_id, name, exam_type, start_date, end_date, is_published, created_by_user_id, created_at
               FROM examinations
               ${baseClause}
                 AND is_published = 1
                 AND (class_id IN (${ph}) OR EXISTS (
                   SELECT 1 FROM exam_subjects es
                   WHERE es.examination_id = examinations.id
                     AND es.class_id IN (${ph})
                 ))`
            )
            .bind(...params, ...chunk, ...chunk)
        );
      }
      const seen = new Set();
      const merged = [];
      for (let i = 0; i < statements.length; i += 50) {
        const batchResults = await dbPerformance.batch(statements.slice(i, i + 50));
        for (const res of batchResults) {
          for (const row of res.results || []) {
            if (seen.has(row.id)) continue;
            seen.add(row.id);
            merged.push(mapExaminationRow(row));
          }
        }
      }
      merged.sort(
        (a, b) =>
          String(b.startDate).localeCompare(String(a.startDate)) ||
          String(b.createdAt).localeCompare(String(a.createdAt))
      );
      return {
        total: merged.length,
        examinations: merged.slice(filters.offset, filters.offset + filters.limit),
      };
    } else if (ctIds.length > 0) {
      const branches = [
        `class_id IN (${buildPlaceholders(ctIds.length)})`,
        'class_id IS NULL',
      ];
      params.push(...ctIds);
      if (regIds.length > 0) {
        const ph = buildPlaceholders(regIds.length);
        branches.push(
          `(is_published = 1 AND (class_id IN (${ph}) OR EXISTS (
             SELECT 1 FROM exam_subjects es
             WHERE es.examination_id = examinations.id
               AND es.class_id IN (${ph})
           )))`
        );
        params.push(...regIds, ...regIds);
      }
      where.push(`(${branches.join(' OR ')})`);
    } else if (2 * regIds.length > 75) {
      const baseClause = `WHERE ${where.join(' AND ')} AND is_published = 1`;
      const statements = chunkArray(regIds, 30).map((chunk) => {
        const ph = buildPlaceholders(chunk.length);
        return dbPerformance
          .prepare(
            `SELECT id, academic_session_id, class_id, name, exam_type, start_date, end_date, is_published, created_by_user_id, created_at
             FROM examinations
             ${baseClause}
               AND (class_id IN (${ph}) OR EXISTS (
                 SELECT 1 FROM exam_subjects es
                 WHERE es.examination_id = examinations.id
                   AND es.class_id IN (${ph})
               ))`
          )
          .bind(...params, ...chunk, ...chunk);
      });
      const seen = new Set();
      const merged = [];
      for (let i = 0; i < statements.length; i += 50) {
        const batchResults = await dbPerformance.batch(statements.slice(i, i + 50));
        for (const res of batchResults) {
          for (const row of res.results || []) {
            if (seen.has(row.id)) continue;
            seen.add(row.id);
            merged.push(mapExaminationRow(row));
          }
        }
      }
      merged.sort(
        (a, b) =>
          String(b.startDate).localeCompare(String(a.startDate)) ||
          String(b.createdAt).localeCompare(String(a.createdAt))
      );
      return {
        total: merged.length,
        examinations: merged.slice(filters.offset, filters.offset + filters.limit),
      };
    } else {
      const ph = buildPlaceholders(regIds.length);
      where.push('is_published = 1');
      where.push(
        `(class_id IN (${ph}) OR EXISTS (
           SELECT 1 FROM exam_subjects es
           WHERE es.examination_id = examinations.id
             AND es.class_id IN (${ph})
         ))`
      );
      params.push(...regIds, ...regIds);
    }
  } else {
    if (filters.academicSessionId) {
      where.push('academic_session_id = ?');
      params.push(filters.academicSessionId);
    }
    if (filters.classId) {
      where.push('class_id = ?');
      params.push(filters.classId);
    }
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRes, rowsRes] = await dbPerformance.batch([
    dbPerformance.prepare(`SELECT COUNT(*) AS total FROM examinations ${clause}`).bind(...params),
    dbPerformance
      .prepare(
        `SELECT id, academic_session_id, class_id, name, exam_type, start_date, end_date, is_published, created_by_user_id, created_at
         FROM examinations
         ${clause}
         ORDER BY start_date DESC, created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, filters.limit, filters.offset),
  ]);

  return {
    total: Number(countRes.results[0]?.total ?? 0),
    examinations: (rowsRes.results || []).map(mapExaminationRow),
  };
}

/**
 * List examinations for a set of academic session IDs (used for student results).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ academicSessionIds: string[], publishedOnly: boolean, examinationId?: string }} filters
 */
export async function listExaminationsForSessions(
  dbPerformance,
  { academicSessionIds, publishedOnly, examinationId }
) {
  if (!academicSessionIds || academicSessionIds.length === 0) {
    return [];
  }

  const results = [];
  for (const chunk of chunkArray(academicSessionIds)) {
    const where = [`academic_session_id IN (${buildPlaceholders(chunk.length)})`];
    const params = [...chunk];

    if (publishedOnly) {
      where.push('is_published = 1');
    }
    if (examinationId) {
      where.push('id = ?');
      params.push(examinationId);
    }

    const res = await dbPerformance
      .prepare(
        `SELECT id, academic_session_id, class_id, name, exam_type, start_date, end_date, is_published, created_by_user_id, created_at
         FROM examinations
         WHERE ${where.join(' AND ')}
         ORDER BY start_date DESC, created_at DESC`
      )
      .bind(...params)
      .all();

    for (const row of res.results || []) {
      results.push(mapExaminationRow(row));
    }
  }

  return results;
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ id: string, academicSessionId: string, classId?: string | null, name: string, examType: string, startDate: string, endDate: string, isPublished: number, createdByUserId?: string | null, createdAt: string }} exam
 */
export async function createExamination(dbPerformance, exam, auditStatement = null) {
  const stmt = dbPerformance
    .prepare(
      `INSERT INTO examinations (
        id, academic_session_id, class_id, name, exam_type, start_date, end_date, is_published, created_by_user_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      exam.id,
      exam.academicSessionId,
      exam.classId ?? null,
      exam.name,
      exam.examType,
      exam.startDate,
      exam.endDate,
      exam.isPublished,
      exam.createdByUserId ?? null,
      exam.createdAt
    );

  if (auditStatement) {
    return await dbPerformance.batch([stmt, auditStatement]);
  }
  return await stmt.run();
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} examinationId
 * @param {Record<string, unknown>} fields
 * @param {unknown} [auditStatement]
 */
export async function updateExamination(dbPerformance, examinationId, fields, auditStatement = null) {
  const columnMap = {
    name: 'name',
    examType: 'exam_type',
    startDate: 'start_date',
    endDate: 'end_date',
  };

  const sets = [];
  const params = [];

  for (const [key, col] of Object.entries(columnMap)) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      sets.push(`${col} = ?`);
      params.push(fields[key]);
    }
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'isPublished')) {
    sets.push('is_published = ?');
    params.push(fields.isPublished ? 1 : 0);
  }

  if (sets.length === 0) {
    return null;
  }

  params.push(examinationId);
  const stmt = dbPerformance
    .prepare(`UPDATE examinations SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...params);

  if (auditStatement) {
    return await dbPerformance.batch([stmt, auditStatement]);
  }
  return await stmt.run();
}

// ---------------------------------------------------------------------------
// Exam Subjects
// ---------------------------------------------------------------------------

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} examSubjectId
 */
export async function findExamSubjectById(dbPerformance, examSubjectId) {
  const row = await dbPerformance
    .prepare(
      `SELECT id, examination_id, class_id, subject_id, exam_date, max_marks, passing_marks
       FROM exam_subjects
       WHERE id = ?
       LIMIT 1`
    )
    .bind(examSubjectId)
    .first();
  return mapExamSubjectRow(row);
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} examinationId
 * @param {string} classId
 */
export async function listExamSubjectsByExaminationAndClass(
  dbPerformance,
  examinationId,
  classId
) {
  const res = await dbPerformance
    .prepare(
      `SELECT id, examination_id, class_id, subject_id, exam_date, max_marks, passing_marks
       FROM exam_subjects
       WHERE examination_id = ? AND class_id = ?
       ORDER BY exam_date ASC, id ASC`
    )
    .bind(examinationId, classId)
    .all();
  return (res.results || []).map(mapExamSubjectRow);
}

/**
 * Batch-fetch all exam subjects for a set of examination IDs.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string[]} examinationIds
 */
export async function listExamSubjectsForExaminations(dbPerformance, examinationIds) {
  const uniqueIds = [...new Set((examinationIds || []).filter(Boolean))];
  if (uniqueIds.length === 0) {
    return [];
  }
  const statements = chunkArray(uniqueIds, MAX_IN_PARAMS).map((chunk) =>
    dbPerformance
      .prepare(
        `SELECT id, examination_id, class_id, subject_id, exam_date, max_marks, passing_marks
         FROM exam_subjects
         WHERE examination_id IN (${buildPlaceholders(chunk.length)})
         ORDER BY exam_date ASC, id ASC`
      )
      .bind(...chunk)
  );
  const batchResults = await dbPerformance.batch(statements);
  const rows = [];
  for (const res of batchResults) {
    for (const row of res.results || []) {
      rows.push(mapExamSubjectRow(row));
    }
  }
  return rows;
}

/**
 * Check whether an examination has at least one scheduled paper in any of `classIds`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} examinationId
 * @param {string[]} classIds
 * @returns {Promise<boolean>}
 */
export async function hasExamSubjectsForClasses(dbPerformance, examinationId, classIds) {
  const uniqueIds = [...new Set((classIds || []).filter(Boolean))];
  if (!examinationId || uniqueIds.length === 0) {
    return false;
  }

  for (const chunk of chunkArray(uniqueIds, MAX_IN_PARAMS)) {
    const row = await dbPerformance
      .prepare(
        `SELECT 1 AS ok
         FROM exam_subjects
         WHERE examination_id = ?
           AND class_id IN (${buildPlaceholders(chunk.length)})
         LIMIT 1`
      )
      .bind(examinationId, ...chunk)
      .first();
    if (row?.ok === 1) {
      return true;
    }
  }
  return false;
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ examinationId?: string, classId?: string, classIds?: string[], subjectId?: string, limit: number, offset: number }} filters
 */
export async function listExamSubjectsPaginated(dbPerformance, filters) {
  const baseWhere = [];
  const baseParams = [];

  if (filters.examinationId) {
    baseWhere.push('examination_id = ?');
    baseParams.push(filters.examinationId);
  }
  if (filters.classId) {
    baseWhere.push('class_id = ?');
    baseParams.push(filters.classId);
  }
  if (filters.subjectId) {
    baseWhere.push('subject_id = ?');
    baseParams.push(filters.subjectId);
  }

  const classIds = Array.isArray(filters.classIds)
    ? [...new Set(filters.classIds.filter(Boolean))]
    : null;
  if (classIds && classIds.length === 0) {
    return { total: 0, examSubjects: [] };
  }
  if (filters.classId && classIds && !classIds.includes(filters.classId)) {
    return { total: 0, examSubjects: [] };
  }

  if (!filters.classId && classIds && classIds.length > MAX_IN_PARAMS) {
    const statements = chunkArray(classIds, MAX_IN_PARAMS).map((chunk) => {
      const where = [`class_id IN (${buildPlaceholders(chunk.length)})`, ...baseWhere];
      return dbPerformance
        .prepare(
          `SELECT id, examination_id, class_id, subject_id, exam_date, max_marks, passing_marks
           FROM exam_subjects
           WHERE ${where.join(' AND ')}`
        )
        .bind(...chunk, ...baseParams);
    });
    const merged = [];
    for (let i = 0; i < statements.length; i += 50) {
      const batchResults = await dbPerformance.batch(statements.slice(i, i + 50));
      for (const res of batchResults) {
        for (const row of res.results || []) {
          merged.push(mapExamSubjectRow(row));
        }
      }
    }
    merged.sort(
      (a, b) =>
        String(a.examDate).localeCompare(String(b.examDate)) ||
        String(a.id).localeCompare(String(b.id))
    );
    return {
      total: merged.length,
      examSubjects: merged.slice(filters.offset, filters.offset + filters.limit),
    };
  }

  const where = [...baseWhere];
  const params = [...baseParams];
  if (!filters.classId && classIds) {
    where.push(`class_id IN (${buildPlaceholders(classIds.length)})`);
    params.push(...classIds);
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRes, rowsRes] = await dbPerformance.batch([
    dbPerformance.prepare(`SELECT COUNT(*) AS total FROM exam_subjects ${clause}`).bind(...params),
    dbPerformance
      .prepare(
        `SELECT id, examination_id, class_id, subject_id, exam_date, max_marks, passing_marks
         FROM exam_subjects
         ${clause}
         ORDER BY exam_date ASC, id ASC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, filters.limit, filters.offset),
  ]);

  return {
    total: Number(countRes.results[0]?.total ?? 0),
    examSubjects: (rowsRes.results || []).map(mapExamSubjectRow),
  };
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ id: string, examinationId: string, classId: string, subjectId: string, examDate: string, maxMarks: number, passingMarks: number }} subject
 */
export async function createExamSubject(dbPerformance, subject, auditStatement = null) {
  const stmt = dbPerformance
    .prepare(
      `INSERT INTO exam_subjects (
        id, examination_id, class_id, subject_id, exam_date, max_marks, passing_marks
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      subject.id,
      subject.examinationId,
      subject.classId,
      subject.subjectId,
      subject.examDate,
      subject.maxMarks,
      subject.passingMarks
    );

  if (auditStatement) {
    return await dbPerformance.batch([stmt, auditStatement]);
  }
  return await stmt.run();
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} examSubjectId
 * @param {Record<string, unknown>} fields
 * @param {unknown} [auditStatement]
 */
export async function updateExamSubject(dbPerformance, examSubjectId, fields, auditStatement = null) {
  const columnMap = {
    examDate: 'exam_date',
    maxMarks: 'max_marks',
    passingMarks: 'passing_marks',
  };

  const sets = [];
  const params = [];

  for (const [key, col] of Object.entries(columnMap)) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      sets.push(`${col} = ?`);
      params.push(fields[key]);
    }
  }

  if (sets.length === 0) {
    return null;
  }

  params.push(examSubjectId);
  const stmt = dbPerformance
    .prepare(`UPDATE exam_subjects SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...params);

  if (auditStatement) {
    return await dbPerformance.batch([stmt, auditStatement]);
  }
  return await stmt.run();
}

/**
 * Return the highest recorded non-absent mark for an exam subject, or `null` if none recorded.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} examSubjectId
 * @returns {Promise<number | null>}
 */
export async function findMaxRecordedMarksForExamSubject(dbPerformance, examSubjectId) {
  const row = await dbPerformance
    .prepare(
      `SELECT MAX(marks_obtained) AS max_recorded
       FROM exam_marks
       WHERE exam_subject_id = ?
         AND is_absent = 0
         AND marks_obtained IS NOT NULL`
    )
    .bind(examSubjectId)
    .first();
  if (!row || row.max_recorded === null || row.max_recorded === undefined) {
    return null;
  }
  return Number(row.max_recorded);
}

// ---------------------------------------------------------------------------
// Exam Marks
// ---------------------------------------------------------------------------

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} examMarkId
 */
export async function findExamMarkById(dbPerformance, examMarkId) {
  const row = await dbPerformance
    .prepare(
      `SELECT id, exam_subject_id, enrollment_id, marks_obtained, is_absent, remarks, entered_by_teacher_id, created_at
       FROM exam_marks
       WHERE id = ?
       LIMIT 1`
    )
    .bind(examMarkId)
    .first();
  return mapExamMarkRow(row);
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} examSubjectId
 * @param {string} enrollmentId
 */
export async function findExamMarkBySubjectAndEnrollment(
  dbPerformance,
  examSubjectId,
  enrollmentId
) {
  const row = await dbPerformance
    .prepare(
      `SELECT id, exam_subject_id, enrollment_id, marks_obtained, is_absent, remarks, entered_by_teacher_id, created_at
       FROM exam_marks
       WHERE exam_subject_id = ? AND enrollment_id = ?
       LIMIT 1`
    )
    .bind(examSubjectId, enrollmentId)
    .first();
  return mapExamMarkRow(row);
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{
 *   examSubjectId?: string,
 *   enrollmentId?: string,
 *   teacherScope?: { activeSessionId: string | null, classTeacherClassIds?: string[] } | null,
 *   limit: number,
 *   offset: number,
 * }} filters
 */
export async function listExamMarksPaginated(dbPerformance, filters) {
  if (filters.teacherScope) {
    const { activeSessionId, classTeacherClassIds } = filters.teacherScope;
    const ctIds = [...new Set((classTeacherClassIds || []).filter(Boolean))];
    if (!activeSessionId || ctIds.length === 0) {
      return { total: 0, examMarks: [] };
    }

    const baseWhere = ['ex.academic_session_id = ?'];
    const baseParams = [activeSessionId];
    if (filters.examSubjectId) {
      baseWhere.push('em.exam_subject_id = ?');
      baseParams.push(filters.examSubjectId);
    }
    if (filters.enrollmentId) {
      baseWhere.push('em.enrollment_id = ?');
      baseParams.push(filters.enrollmentId);
    }

    if (ctIds.length > MAX_IN_PARAMS) {
      const statements = chunkArray(ctIds, MAX_IN_PARAMS).map((chunk) =>
        dbPerformance
          .prepare(
            `SELECT em.id, em.exam_subject_id, em.enrollment_id, em.marks_obtained, em.is_absent, em.remarks, em.entered_by_teacher_id, em.created_at
             FROM exam_marks em
             INNER JOIN exam_subjects es ON es.id = em.exam_subject_id
             INNER JOIN examinations ex ON ex.id = es.examination_id
             WHERE ${baseWhere.join(' AND ')}
               AND es.class_id IN (${buildPlaceholders(chunk.length)})`
          )
          .bind(...baseParams, ...chunk)
      );
      const merged = [];
      for (let i = 0; i < statements.length; i += 50) {
        const batchResults = await dbPerformance.batch(statements.slice(i, i + 50));
        for (const res of batchResults) {
          for (const row of res.results || []) {
            merged.push(mapExamMarkRow(row));
          }
        }
      }
      merged.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return {
        total: merged.length,
        examMarks: merged.slice(filters.offset, filters.offset + filters.limit),
      };
    }

    const where = [...baseWhere, `es.class_id IN (${buildPlaceholders(ctIds.length)})`];
    const params = [...baseParams, ...ctIds];
    const clause = `WHERE ${where.join(' AND ')}`;

    const [countRes, rowsRes] = await dbPerformance.batch([
      dbPerformance
        .prepare(
          `SELECT COUNT(*) AS total
           FROM exam_marks em
           INNER JOIN exam_subjects es ON es.id = em.exam_subject_id
           INNER JOIN examinations ex ON ex.id = es.examination_id
           ${clause}`
        )
        .bind(...params),
      dbPerformance
        .prepare(
          `SELECT em.id, em.exam_subject_id, em.enrollment_id, em.marks_obtained, em.is_absent, em.remarks, em.entered_by_teacher_id, em.created_at
           FROM exam_marks em
           INNER JOIN exam_subjects es ON es.id = em.exam_subject_id
           INNER JOIN examinations ex ON ex.id = es.examination_id
           ${clause}
           ORDER BY em.created_at DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...params, filters.limit, filters.offset),
    ]);

    return {
      total: Number(countRes.results[0]?.total ?? 0),
      examMarks: (rowsRes.results || []).map(mapExamMarkRow),
    };
  }

  const where = [];
  const params = [];

  if (filters.examSubjectId) {
    where.push('exam_subject_id = ?');
    params.push(filters.examSubjectId);
  }
  if (filters.enrollmentId) {
    where.push('enrollment_id = ?');
    params.push(filters.enrollmentId);
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRes, rowsRes] = await dbPerformance.batch([
    dbPerformance.prepare(`SELECT COUNT(*) AS total FROM exam_marks ${clause}`).bind(...params),
    dbPerformance
      .prepare(
        `SELECT id, exam_subject_id, enrollment_id, marks_obtained, is_absent, remarks, entered_by_teacher_id, created_at
         FROM exam_marks
         ${clause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, filters.limit, filters.offset),
  ]);

  return {
    total: Number(countRes.results[0]?.total ?? 0),
    examMarks: (rowsRes.results || []).map(mapExamMarkRow),
  };
}

/**
 * Fetch exam marks for a list of `exam_subject_id`s and a list of `enrollment_id`s.
 * Uses bounded `IN (...)` chunks to respect D1 parameter limits.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string[]} examSubjectIds
 * @param {string[]} enrollmentIds
 */
export async function listExamMarksForSubjectsAndEnrollments(
  dbPerformance,
  examSubjectIds,
  enrollmentIds
) {
  const uniqueSubjectIds = [...new Set((examSubjectIds || []).filter(Boolean))];
  const uniqueEnrollmentIds = [...new Set((enrollmentIds || []).filter(Boolean))];
  if (uniqueSubjectIds.length === 0 || uniqueEnrollmentIds.length === 0) {
    return [];
  }

  const subjectChunks = chunkArray(uniqueSubjectIds, 40);
  const enrollmentChunks = chunkArray(uniqueEnrollmentIds, 40);
  const statements = [];

  for (const subChunk of subjectChunks) {
    for (const enrChunk of enrollmentChunks) {
      statements.push(
        dbPerformance
          .prepare(
            `SELECT id, exam_subject_id, enrollment_id, marks_obtained, is_absent, remarks, entered_by_teacher_id, created_at
             FROM exam_marks
             WHERE exam_subject_id IN (${buildPlaceholders(subChunk.length)})
               AND enrollment_id IN (${buildPlaceholders(enrChunk.length)})`
          )
          .bind(...subChunk, ...enrChunk)
      );
    }
  }

  const marks = [];
  for (let i = 0; i < statements.length; i += 100) {
    const batchResults = await dbPerformance.batch(statements.slice(i, i + 100));
    for (const res of batchResults) {
      for (const row of res.results || []) {
        marks.push(mapExamMarkRow(row));
      }
    }
  }

  return marks;
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ id: string, examSubjectId: string, enrollmentId: string, marksObtained: number | null, isAbsent: number, remarks: string | null, enteredByTeacherId: string | null, createdAt: string }} mark
 * @param {unknown} [auditStatement]
 */
export async function createExamMark(dbPerformance, mark, auditStatement = null) {
  const stmt = dbPerformance
    .prepare(
      `INSERT INTO exam_marks (
        id, exam_subject_id, enrollment_id, marks_obtained, is_absent, remarks, entered_by_teacher_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      mark.id,
      mark.examSubjectId,
      mark.enrollmentId,
      mark.marksObtained,
      mark.isAbsent,
      mark.remarks ?? null,
      mark.enteredByTeacherId ?? null,
      mark.createdAt
    );

  if (auditStatement) {
    return await dbPerformance.batch([stmt, auditStatement]);
  }
  return await stmt.run();
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} examMarkId
 * @param {{ marksObtained?: number | null, isAbsent?: boolean, remarks?: string | null, enteredByTeacherId?: string | null }} fields
 * @param {unknown} [auditStatement]
 */
export async function updateExamMark(dbPerformance, examMarkId, fields, auditStatement = null) {
  const sets = [];
  const params = [];

  if (Object.prototype.hasOwnProperty.call(fields, 'marksObtained')) {
    sets.push('marks_obtained = ?');
    params.push(fields.marksObtained ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'isAbsent')) {
    sets.push('is_absent = ?');
    params.push(fields.isAbsent ? 1 : 0);
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'remarks')) {
    sets.push('remarks = ?');
    params.push(fields.remarks ?? null);
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'enteredByTeacherId')) {
    sets.push('entered_by_teacher_id = ?');
    params.push(fields.enteredByTeacherId ?? null);
  }

  if (sets.length === 0) {
    return null;
  }

  params.push(examMarkId);
  const stmt = dbPerformance
    .prepare(`UPDATE exam_marks SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...params);

  if (auditStatement) {
    return await dbPerformance.batch([stmt, auditStatement]);
  }
  return await stmt.run();
}

// ---------------------------------------------------------------------------
// Performance Records
// ---------------------------------------------------------------------------

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} recordId
 */
export async function findPerformanceRecordById(dbPerformance, recordId) {
  const row = await dbPerformance
    .prepare(
      `SELECT id, enrollment_id, teacher_profile_id, subject_id, evaluation_date, category, marks_obtained, max_marks, remarks, created_at
       FROM performance_records
       WHERE id = ?
       LIMIT 1`
    )
    .bind(recordId)
    .first();
  return mapPerformanceRecordRow(row);
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{
 *   enrollmentId?: string,
 *   enrollmentIds?: string[],
 *   teacherProfileId?: string,
 *   includeOwnTeacherProfileId?: string,
 *   subjectId?: string,
 *   category?: string,
 *   fromDate?: string,
 *   toDate?: string,
 *   limit: number,
 *   offset: number,
 * }} filters
 */
export async function listPerformanceRecordsPaginated(dbPerformance, filters) {
  const baseWhere = [];
  const baseParams = [];

  if (filters.teacherProfileId) {
    baseWhere.push('teacher_profile_id = ?');
    baseParams.push(filters.teacherProfileId);
  }
  if (filters.subjectId) {
    baseWhere.push('subject_id = ?');
    baseParams.push(filters.subjectId);
  }
  if (filters.category) {
    baseWhere.push('category = ?');
    baseParams.push(filters.category);
  }
  if (filters.fromDate) {
    baseWhere.push('evaluation_date >= ?');
    baseParams.push(filters.fromDate);
  }
  if (filters.toDate) {
    baseWhere.push('evaluation_date <= ?');
    baseParams.push(filters.toDate);
  }

  const enrollmentIds = Array.isArray(filters.enrollmentIds) ? filters.enrollmentIds : null;
  const ownTeacherId =
    !filters.teacherProfileId && filters.includeOwnTeacherProfileId
      ? filters.includeOwnTeacherProfileId
      : null;

  if (enrollmentIds && enrollmentIds.length === 0 && !ownTeacherId) {
    return { total: 0, records: [] };
  }

  if (
    filters.enrollmentId &&
    enrollmentIds &&
    !enrollmentIds.includes(filters.enrollmentId) &&
    !ownTeacherId
  ) {
    return { total: 0, records: [] };
  }

  if (!filters.enrollmentId && enrollmentIds && enrollmentIds.length > MAX_IN_PARAMS) {
    const chunks = chunkArray(enrollmentIds, MAX_IN_PARAMS);
    const allStatements = chunks.map((chunk) => {
      const where = [`enrollment_id IN (${buildPlaceholders(chunk.length)})`, ...baseWhere];
      return dbPerformance
        .prepare(
          `SELECT id, enrollment_id, teacher_profile_id, subject_id, evaluation_date, category, marks_obtained, max_marks, remarks, created_at
           FROM performance_records
           WHERE ${where.join(' AND ')}`
        )
        .bind(...chunk, ...baseParams);
    });
    if (ownTeacherId) {
      const where = ['teacher_profile_id = ?', ...baseWhere];
      allStatements.push(
        dbPerformance
          .prepare(
            `SELECT id, enrollment_id, teacher_profile_id, subject_id, evaluation_date, category, marks_obtained, max_marks, remarks, created_at
             FROM performance_records
             WHERE ${where.join(' AND ')}`
          )
          .bind(ownTeacherId, ...baseParams)
      );
    }

    const seen = new Set();
    const merged = [];
    for (let i = 0; i < allStatements.length; i += 50) {
      const batchResults = await dbPerformance.batch(allStatements.slice(i, i + 50));
      for (const res of batchResults) {
        for (const row of res.results || []) {
          if (seen.has(row.id)) continue;
          seen.add(row.id);
          merged.push(mapPerformanceRecordRow(row));
        }
      }
    }
    merged.sort(
      (a, b) =>
        String(b.evaluationDate).localeCompare(String(a.evaluationDate)) ||
        String(b.createdAt).localeCompare(String(a.createdAt))
    );
    return {
      total: merged.length,
      records: merged.slice(filters.offset, filters.offset + filters.limit),
    };
  }

  const where = [...baseWhere];
  const params = [...baseParams];

  if (filters.enrollmentId) {
    where.push('enrollment_id = ?');
    params.push(filters.enrollmentId);
  }
  if (enrollmentIds) {
    if (enrollmentIds.length === 0) {
      // Only reached when ownTeacherId is set.
      where.push('teacher_profile_id = ?');
      params.push(ownTeacherId);
    } else if (ownTeacherId) {
      if (filters.enrollmentId && !enrollmentIds.includes(filters.enrollmentId)) {
        where.push('teacher_profile_id = ?');
        params.push(ownTeacherId);
      } else {
        where.push(
          `(enrollment_id IN (${buildPlaceholders(enrollmentIds.length)}) OR teacher_profile_id = ?)`
        );
        params.push(...enrollmentIds, ownTeacherId);
      }
    } else {
      const scopedIds =
        enrollmentIds.length <= MAX_IN_PARAMS
          ? enrollmentIds
          : chunkArray(enrollmentIds, MAX_IN_PARAMS).find((c) => c.includes(filters.enrollmentId)) ||
            [];
      if (scopedIds.length === 0) {
        return { total: 0, records: [] };
      }
      where.push(`enrollment_id IN (${buildPlaceholders(scopedIds.length)})`);
      params.push(...scopedIds);
    }
  } else if (ownTeacherId) {
    where.push('teacher_profile_id = ?');
    params.push(ownTeacherId);
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRes, rowsRes] = await dbPerformance.batch([
    dbPerformance
      .prepare(`SELECT COUNT(*) AS total FROM performance_records ${clause}`)
      .bind(...params),
    dbPerformance
      .prepare(
        `SELECT id, enrollment_id, teacher_profile_id, subject_id, evaluation_date, category, marks_obtained, max_marks, remarks, created_at
         FROM performance_records
         ${clause}
         ORDER BY evaluation_date DESC, created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, filters.limit, filters.offset),
  ]);

  return {
    total: Number(countRes.results[0]?.total ?? 0),
    records: (rowsRes.results || []).map(mapPerformanceRecordRow),
  };
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ id: string, enrollmentId: string, teacherProfileId: string, subjectId: string | null, evaluationDate: string, category: string, marksObtained: number | null, maxMarks: number | null, remarks: string, createdAt: string }} record
 * @param {unknown} [auditStatement]
 */
export async function createPerformanceRecord(dbPerformance, record, auditStatement = null) {
  const stmt = dbPerformance
    .prepare(
      `INSERT INTO performance_records (
        id, enrollment_id, teacher_profile_id, subject_id, evaluation_date, category, marks_obtained, max_marks, remarks, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      record.id,
      record.enrollmentId,
      record.teacherProfileId,
      record.subjectId ?? null,
      record.evaluationDate,
      record.category,
      record.marksObtained ?? null,
      record.maxMarks ?? null,
      record.remarks,
      record.createdAt
    );

  if (auditStatement) {
    return await dbPerformance.batch([stmt, auditStatement]);
  }
  return await stmt.run();
}

/**
 * Atomically upsert multiple daily performance/remark records in `DB_PERFORMANCE`.
 * Uses `ON CONFLICT` against `idx_performance_records_upsert` to stay race-safe.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {Array<{ id: string, existingId?: string | null, enrollmentId: string, teacherProfileId: string, subjectId: string | null, evaluationDate: string, category: string, marksObtained: number | null, maxMarks: number | null, remarks: string, createdAt: string }>} records
 * @param {unknown} [auditStatement]
 */
export async function bulkCreatePerformanceRecordsBatch(dbPerformance, records, auditStatement = null) {
  const CHUNK_SIZE = 199;
  for (let i = 0; i < records.length; i += CHUNK_SIZE) {
    const chunk = records.slice(i, i + CHUNK_SIZE);
    const statements = chunk.map((record) =>
      record.existingId
        ? dbPerformance
            .prepare(
              `UPDATE performance_records
               SET marks_obtained = ?, max_marks = ?, remarks = ?
               WHERE id = ?`
            )
            .bind(
              record.marksObtained ?? null,
              record.maxMarks ?? null,
              record.remarks,
              record.existingId
            )
        : dbPerformance
            .prepare(
              `INSERT INTO performance_records (
                id, enrollment_id, teacher_profile_id, subject_id, evaluation_date, category, marks_obtained, max_marks, remarks, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(teacher_profile_id, evaluation_date, category, COALESCE(subject_id, ''), enrollment_id)
              DO UPDATE SET
                marks_obtained = excluded.marks_obtained,
                max_marks = excluded.max_marks,
                remarks = excluded.remarks`
            )
            .bind(
              record.id,
              record.enrollmentId,
              record.teacherProfileId,
              record.subjectId ?? null,
              record.evaluationDate,
              record.category,
              record.marksObtained ?? null,
              record.maxMarks ?? null,
              record.remarks,
              record.createdAt
            )
    );

    if (auditStatement && i + CHUNK_SIZE >= records.length) {
      statements.push(auditStatement);
    }

    await dbPerformance.batch(statements);
  }
}

// ---------------------------------------------------------------------------
// Grading Scales
// ---------------------------------------------------------------------------

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} gradingScaleId
 */
export async function findGradingScaleById(dbPerformance, gradingScaleId) {
  const row = await dbPerformance
    .prepare(
      `SELECT id, academic_session_id, name, grade_label, min_percentage, max_percentage, grade_point, is_passing, effective_from, is_active, created_at
       FROM grading_scales
       WHERE id = ?
       LIMIT 1`
    )
    .bind(gradingScaleId)
    .first();
  return mapGradingScaleRow(row);
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ academicSessionId?: string, name?: string, isActive?: boolean, limit: number, offset: number }} filters
 */
export async function listGradingScalesPaginated(dbPerformance, filters) {
  const where = [];
  const params = [];

  if (filters.academicSessionId) {
    where.push('academic_session_id = ?');
    params.push(filters.academicSessionId);
  }
  if (filters.name) {
    where.push('name = ?');
    params.push(filters.name);
  }
  if (typeof filters.isActive === 'boolean') {
    where.push('is_active = ?');
    params.push(filters.isActive ? 1 : 0);
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRes, rowsRes] = await dbPerformance.batch([
    dbPerformance.prepare(`SELECT COUNT(*) AS total FROM grading_scales ${clause}`).bind(...params),
    dbPerformance
      .prepare(
        `SELECT id, academic_session_id, name, grade_label, min_percentage, max_percentage, grade_point, is_passing, effective_from, is_active, created_at
         FROM grading_scales
         ${clause}
         ORDER BY effective_from DESC, max_percentage DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, filters.limit, filters.offset),
  ]);

  return {
    total: Number(countRes.results[0]?.total ?? 0),
    gradingScales: (rowsRes.results || []).map(mapGradingScaleRow),
  };
}

/**
 * Fetch active grading scales sharing `(academic_session_id, name, effective_from)` for overlap validation.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ academicSessionId: string | null, name: string, effectiveFrom: string, excludeId?: string }} scope
 */
export async function findActiveGradingScalesForOverlapCheck(
  dbPerformance,
  { academicSessionId, name, effectiveFrom, excludeId }
) {
  const where = ['is_active = 1', 'name = ?', 'effective_from = ?'];
  const params = [name, effectiveFrom];

  if (academicSessionId === null || academicSessionId === undefined) {
    where.push('academic_session_id IS NULL');
  } else {
    where.push('academic_session_id = ?');
    params.push(academicSessionId);
  }

  if (excludeId) {
    where.push('id != ?');
    params.push(excludeId);
  }

  const res = await dbPerformance
    .prepare(
      `SELECT id, academic_session_id, name, grade_label, min_percentage, max_percentage, grade_point, is_passing, effective_from, is_active, created_at
       FROM grading_scales
       WHERE ${where.join(' AND ')}
       ORDER BY min_percentage ASC`
    )
    .bind(...params)
    .all();

  return (res.results || []).map(mapGradingScaleRow);
}

/**
 * Fetch active grading scales applicable to `academicSessionId` (session-specific or global `NULL`).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} academicSessionId
 */
export async function listActiveGradingScalesForSession(dbPerformance, academicSessionId) {
  const res = await dbPerformance
    .prepare(
      `SELECT id, academic_session_id, name, grade_label, min_percentage, max_percentage, grade_point, is_passing, effective_from, is_active, created_at
       FROM grading_scales
       WHERE is_active = 1
         AND (academic_session_id = ? OR academic_session_id IS NULL)
       ORDER BY
         CASE WHEN academic_session_id = ? THEN 0 ELSE 1 END ASC,
         effective_from DESC,
         name ASC,
         min_percentage DESC,
         created_at ASC`
    )
    .bind(academicSessionId, academicSessionId)
    .all();

  return (res.results || []).map(mapGradingScaleRow);
}

/**
 * Fetch all active grading scales applicable to any of the provided session IDs (plus global scales).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string[]} academicSessionIds
 */
export async function listActiveGradingScalesForSessions(dbPerformance, academicSessionIds) {
  const uniqueIds = [...new Set((academicSessionIds || []).filter(Boolean))];
  if (uniqueIds.length === 0) {
    const res = await dbPerformance
      .prepare(
        `SELECT id, academic_session_id, name, grade_label, min_percentage, max_percentage, grade_point, is_passing, effective_from, is_active, created_at
         FROM grading_scales
         WHERE is_active = 1 AND academic_session_id IS NULL
         ORDER BY effective_from DESC, name ASC, min_percentage DESC, created_at ASC`
      )
      .all();
    return (res.results || []).map(mapGradingScaleRow);
  }

  const statements = chunkArray(uniqueIds, MAX_IN_PARAMS).map((chunk) =>
    dbPerformance
      .prepare(
        `SELECT id, academic_session_id, name, grade_label, min_percentage, max_percentage, grade_point, is_passing, effective_from, is_active, created_at
         FROM grading_scales
         WHERE is_active = 1
           AND (academic_session_id IS NULL OR academic_session_id IN (${buildPlaceholders(chunk.length)}))
         ORDER BY effective_from DESC, name ASC, min_percentage DESC, created_at ASC`
      )
      .bind(...chunk)
  );
  const batchResults = await dbPerformance.batch(statements);
  const seen = new Set();
  const scales = [];
  for (const res of batchResults) {
    for (const row of res.results || []) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      scales.push(mapGradingScaleRow(row));
    }
  }
  return scales;
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ id: string, academicSessionId: string | null, name: string, gradeLabel: string, minPercentage: number, maxPercentage: number, gradePoint: number | null, isPassing: number, effectiveFrom: string, isActive: number, createdAt: string }} scale
 * @param {unknown} [auditStatement]
 */
export async function createGradingScale(dbPerformance, scale, auditStatement = null) {
  const stmt = dbPerformance
    .prepare(
      `INSERT INTO grading_scales (
        id, academic_session_id, name, grade_label, min_percentage, max_percentage, grade_point, is_passing, effective_from, is_active, created_at
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE ? = 0 OR NOT EXISTS (
        SELECT 1 FROM grading_scales
        WHERE is_active = 1
          AND name = ?
          AND effective_from = ?
          AND (
            (? IS NULL AND academic_session_id IS NULL)
            OR (? IS NOT NULL AND academic_session_id = ?)
          )
          AND min_percentage <= ?
          AND max_percentage >= ?
      )`
    )
    .bind(
      scale.id,
      scale.academicSessionId ?? null,
      scale.name,
      scale.gradeLabel,
      scale.minPercentage,
      scale.maxPercentage,
      scale.gradePoint ?? null,
      scale.isPassing,
      scale.effectiveFrom,
      scale.isActive,
      scale.createdAt,
      scale.isActive,
      scale.name,
      scale.effectiveFrom,
      scale.academicSessionId ?? null,
      scale.academicSessionId ?? null,
      scale.academicSessionId ?? null,
      scale.maxPercentage,
      scale.minPercentage
    );

  if (auditStatement) {
    return await dbPerformance.batch([stmt, auditStatement]);
  }
  return await stmt.run();
}

/**
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} gradingScaleId
 * @param {Record<string, unknown>} fields
 * @param {{ academicSessionId: string | null, name: string, effectiveFrom: string, minPercentage: number, maxPercentage: number, isActive: boolean }} [overlapGuard]
 * @param {unknown} [auditStatement]
 */
export async function updateGradingScale(
  dbPerformance,
  gradingScaleId,
  fields,
  overlapGuard = null,
  auditStatement = null
) {
  const columnMap = {
    academicSessionId: 'academic_session_id',
    name: 'name',
    gradeLabel: 'grade_label',
    minPercentage: 'min_percentage',
    maxPercentage: 'max_percentage',
    gradePoint: 'grade_point',
    effectiveFrom: 'effective_from',
  };

  const sets = [];
  const params = [];

  for (const [key, col] of Object.entries(columnMap)) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      sets.push(`${col} = ?`);
      params.push(fields[key] ?? null);
    }
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'isPassing')) {
    sets.push('is_passing = ?');
    params.push(fields.isPassing ? 1 : 0);
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'isActive')) {
    sets.push('is_active = ?');
    params.push(fields.isActive ? 1 : 0);
  }

  if (sets.length === 0) {
    return null;
  }

  let stmt;
  if (overlapGuard) {
    stmt = dbPerformance
      .prepare(
        `UPDATE grading_scales
         SET ${sets.join(', ')}
         WHERE id = ?
           AND (? = 0 OR NOT EXISTS (
             SELECT 1 FROM grading_scales
             WHERE is_active = 1
               AND name = ?
               AND effective_from = ?
               AND (
                 (? IS NULL AND academic_session_id IS NULL)
                 OR (? IS NOT NULL AND academic_session_id = ?)
               )
               AND min_percentage <= ?
               AND max_percentage >= ?
               AND id != ?
           ))`
      )
      .bind(
        ...params,
        gradingScaleId,
        overlapGuard.isActive ? 1 : 0,
        overlapGuard.name,
        overlapGuard.effectiveFrom,
        overlapGuard.academicSessionId ?? null,
        overlapGuard.academicSessionId ?? null,
        overlapGuard.academicSessionId ?? null,
        overlapGuard.maxPercentage,
        overlapGuard.minPercentage,
        gradingScaleId
      );
  } else {
    params.push(gradingScaleId);
    stmt = dbPerformance
      .prepare(`UPDATE grading_scales SET ${sets.join(', ')} WHERE id = ?`)
      .bind(...params);
  }

  if (auditStatement) {
    return await dbPerformance.batch([stmt, auditStatement]);
  }
  return await stmt.run();
}
