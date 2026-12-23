import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { nowIso, todayIsoDate } from '@/lib/dates/format';
import { createAuditOutboxStatement } from '@/modules/audit/audit.service';
import { listActiveGradingScalesForSession } from '@/modules/performance/performance.repository';
import { matchGradingScale } from '@/modules/performance/performance.service';
import {
  createSchoolResultBatch,
  deleteSchoolResultBatch,
  findSchoolResultById,
  listSchoolResultsPaginated,
  MAX_IN_PARAMS,
  updateSchoolResultBatch,
} from '@/modules/school-results/school-results.repository';

const MAX_SEARCH_STUDENT_MATCHES = 40;

/**
 * Typed domain error for the School Results service.
 */
export class SchoolResultsServiceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} status
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'SchoolResultsServiceError';
    this.code = code;
    this.status = status;
  }
}

function extractAuditIp(meta) {
  return meta?.ipAddress ?? meta?.clientIp ?? null;
}

function isUniqueConstraintError(error) {
  return error instanceof Error && error.message.includes('UNIQUE constraint failed');
}

function isForeignKeyConstraintError(error) {
  return error instanceof Error && error.message.includes('FOREIGN KEY constraint failed');
}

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

function roundTwoDecimals(value) {
  return Math.round(Number(value) * 100) / 100;
}

function roundPercentage(numerator, denominator) {
  if (!denominator || denominator <= 0) {
    return 0;
  }
  const raw = Math.round((numerator / denominator) * 10000) / 100;
  return Math.min(100, Math.max(0, raw));
}

function computeSchoolResultTotals(subjects) {
  let totalObtained = 0;
  let totalMax = 0;

  const normalizedSubjects = subjects.map((subject) => {
    const isAbsent = Boolean(subject.isAbsent);
    const maxMarks = Number(subject.maxMarks);
    const marksObtained = isAbsent ? null : Number(subject.marksObtained);
    totalMax += maxMarks;
    totalObtained += isAbsent ? 0 : marksObtained;

    return {
      id: crypto.randomUUID(),
      subjectName: subject.subjectName.trim(),
      marksObtained,
      maxMarks,
      isAbsent: isAbsent ? 1 : 0,
      remarks: subject.remarks ?? null,
    };
  });

  const roundedObtained = roundTwoDecimals(totalObtained);
  const roundedMax = roundTwoDecimals(totalMax);
  const percentage = roundPercentage(roundedObtained, roundedMax);

  return {
    normalizedSubjects,
    totalObtained: roundedObtained,
    totalMax: roundedMax,
    percentage,
  };
}

async function resolveSessionAndClassExist(workerEnv, academicSessionId, classId) {
  const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);
  const [sessionRes, classRes] = await dbAcademics.batch([
    dbAcademics
      .prepare('SELECT id, name FROM academic_sessions WHERE id = ? LIMIT 1')
      .bind(academicSessionId),
    dbAcademics
      .prepare('SELECT id, name, section FROM classes WHERE id = ? LIMIT 1')
      .bind(classId),
  ]);

  if (!sessionRes.results?.[0]) {
    throw new SchoolResultsServiceError(
      'VALIDATION_ERROR',
      'Referenced academic session does not exist.',
      400
    );
  }
  if (!classRes.results?.[0]) {
    throw new SchoolResultsServiceError(
      'VALIDATION_ERROR',
      'Referenced class does not exist.',
      400
    );
  }
}

async function resolveEligibleEnrollment(workerEnv, { studentId, academicSessionId, classId }) {
  const dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  const row = await dbStudents
    .prepare(
      `SELECT id, student_id, academic_session_id, class_id, enrollment_status
       FROM enrollments
       WHERE student_id = ?
         AND academic_session_id = ?
         AND class_id = ?
         AND enrollment_status IN ('ACTIVE', 'PROMOTED', 'REPEATED')
       ORDER BY start_date DESC, created_at DESC
       LIMIT 1`
    )
    .bind(studentId, academicSessionId, classId)
    .first();

  if (!row) {
    throw new SchoolResultsServiceError(
      'VALIDATION_ERROR',
      'Student does not have an eligible enrollment for the specified academic session and class.',
      400
    );
  }

  return row;
}

async function searchStudentIds(workerEnv, searchTerm) {
  const dbStudents = workerEnv?.[D1_BINDINGS.STUDENTS];
  if (!dbStudents || !searchTerm) {
    return [];
  }

  const pattern = `%${escapeLikePattern(searchTerm)}%`;
  const res = await dbStudents
    .prepare(
      `SELECT id
       FROM students
       WHERE full_name LIKE ? ESCAPE '\\' OR admission_number LIKE ? ESCAPE '\\'
       LIMIT ?`
    )
    .bind(pattern, pattern, MAX_SEARCH_STUDENT_MATCHES)
    .all();

  return (res.results || []).map((row) => row.id).filter(Boolean);
}

/**
 * Hydrate `studentName`, `admissionNumber`, `className`, `classSection`, and `sessionName`
 * across `DB_STUDENTS` and `DB_ACADEMICS` using bounded `IN (...)` chunks (`<= 85` bind params).
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {Array<Record<string, any>>} records
 */
export async function hydrateSchoolResults(workerEnv, records) {
  if (!Array.isArray(records) || records.length === 0) {
    return [];
  }

  const studentIds = [...new Set(records.map((r) => r.studentId).filter(Boolean))];
  const classIds = [...new Set(records.map((r) => r.classId).filter(Boolean))];
  const sessionIds = [...new Set(records.map((r) => r.academicSessionId).filter(Boolean))];

  const studentMap = new Map();
  const classMap = new Map();
  const sessionMap = new Map();

  const tasks = [];

  if (studentIds.length > 0 && workerEnv?.[D1_BINDINGS.STUDENTS]) {
    const dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
    tasks.push(
      (async () => {
        const statements = chunkArray(studentIds, MAX_IN_PARAMS).map((chunk) =>
          dbStudents
            .prepare(
              `SELECT id, full_name, admission_number
               FROM students
               WHERE id IN (${buildPlaceholders(chunk.length)})`
            )
            .bind(...chunk)
        );
        const batchResults = await dbStudents.batch(statements);
        for (const res of batchResults) {
          for (const row of res.results || []) {
            studentMap.set(row.id, {
              studentName: row.full_name,
              admissionNumber: row.admission_number,
            });
          }
        }
      })()
    );
  }

  if ((classIds.length > 0 || sessionIds.length > 0) && workerEnv?.[D1_BINDINGS.ACADEMICS]) {
    const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);
    tasks.push(
      (async () => {
        const classStmts = chunkArray(classIds, MAX_IN_PARAMS).map((chunk) =>
          dbAcademics
            .prepare(
              `SELECT id, name, section
               FROM classes
               WHERE id IN (${buildPlaceholders(chunk.length)})`
            )
            .bind(...chunk)
        );
        const sessionStmts = chunkArray(sessionIds, MAX_IN_PARAMS).map((chunk) =>
          dbAcademics
            .prepare(
              `SELECT id, name
               FROM academic_sessions
               WHERE id IN (${buildPlaceholders(chunk.length)})`
            )
            .bind(...chunk)
        );
        const allStmts = [...classStmts, ...sessionStmts];
        if (allStmts.length === 0) return;

        const batchResults = await dbAcademics.batch(allStmts);
        for (let i = 0; i < classStmts.length; i += 1) {
          for (const row of batchResults[i]?.results || []) {
            classMap.set(row.id, {
              className: row.name,
              classSection: row.section ?? null,
            });
          }
        }
        for (let i = classStmts.length; i < batchResults.length; i += 1) {
          for (const row of batchResults[i]?.results || []) {
            sessionMap.set(row.id, row.name);
          }
        }
      })()
    );
  }

  await Promise.all(tasks);

  return records.map((record) => {
    const student = studentMap.get(record.studentId);
    const cls = classMap.get(record.classId);
    return {
      ...record,
      studentName: student?.studentName ?? null,
      admissionNumber: student?.admissionNumber ?? null,
      className: cls?.className ?? null,
      classSection: cls?.classSection ?? null,
      sessionName: sessionMap.get(record.academicSessionId) ?? null,
    };
  });
}

async function deriveGradeLabelFromScale(dbPerformance, academicSessionId, percentage, examDate) {
  const scales = await listActiveGradingScalesForSession(dbPerformance, academicSessionId);
  if (!scales || scales.length === 0) {
    return { hasActiveScale: false, gradeLabel: null };
  }
  const matched = matchGradingScale(scales, percentage, examDate || todayIsoDate());
  return {
    hasActiveScale: true,
    gradeLabel: matched?.gradeLabel ?? null,
  };
}

/**
 * List school results strictly bounded by the caller's resolved read scope.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {Record<string, unknown>} workerEnv
 * @param {{ page: number, pageSize: number, academicSessionId?: string, classId?: string, studentId?: string, termType?: string, search?: string }} query
 * @param {{ mode: 'ADMIN' | 'STUDENT' | 'PARENT' | 'TEACHER', studentIds?: string[], academicSessionId?: string | null, classIds?: string[] }} scope
 */
export async function listSchoolResultsService(dbPerformance, workerEnv, query, scope) {
  const filters = {
    academicSessionId: query.academicSessionId,
    classId: query.classId,
    studentId: query.studentId,
    termType: query.termType,
    search: query.search,
    searchMatchedStudentIds: undefined,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  };

  if (scope.mode === 'STUDENT' || scope.mode === 'PARENT') {
    if (!Array.isArray(scope.studentIds) || scope.studentIds.length === 0) {
      return { total: 0, results: [] };
    }
    filters.studentIds = scope.studentIds;
  } else if (scope.mode === 'TEACHER') {
    if (
      !scope.academicSessionId ||
      !Array.isArray(scope.classIds) ||
      scope.classIds.length === 0
    ) {
      return { total: 0, results: [] };
    }
    filters.academicSessionId = scope.academicSessionId;
    filters.classIds = scope.classIds;
  }

  if (query.search && (scope.mode === 'ADMIN' || scope.mode === 'TEACHER')) {
    filters.searchMatchedStudentIds = await searchStudentIds(workerEnv, query.search);
  }

  const { total, results } = await listSchoolResultsPaginated(dbPerformance, filters);
  const hydrated = await hydrateSchoolResults(workerEnv, results);
  return { total, results: hydrated };
}

/**
 * Fetch an unhydrated `school_results` record by ID (used before resource-level auth checks).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {string} schoolResultId
 */
export async function getSchoolResultByIdService(dbPerformance, schoolResultId) {
  const result = await findSchoolResultById(dbPerformance, schoolResultId);
  if (!result) {
    throw new SchoolResultsServiceError('NOT_FOUND', 'School result not found.', 404);
  }
  return result;
}

/**
 * Create a new school result after cross-D1 validation of session, class, and enrollment.
 * Computes totals/percentage server-side, optionally derives `gradeLabel` from active grading scale,
 * and writes header, subject rows, and `audit_outbox` atomically inside `DB_PERFORMANCE.batch([...])`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {Record<string, unknown>} workerEnv
 * @param {{ userId: string }} actorSession
 * @param {{
 *   academicSessionId: string,
 *   classId: string,
 *   studentId: string,
 *   schoolName?: string | null,
 *   examName: string,
 *   termType: string,
 *   examDate?: string | null,
 *   gradeLabel?: string | null,
 *   remarks?: string | null,
 *   subjects: Array<{ subjectName: string, isAbsent?: boolean, marksObtained?: number | null, maxMarks: number, remarks?: string | null }>,
 * }} input
 * @param {{ clientIp?: string | null, ipAddress?: string | null, requestId?: string | null }} [meta]
 */
export async function createSchoolResultService(
  dbPerformance,
  workerEnv,
  actorSession,
  input,
  meta = {}
) {
  await resolveSessionAndClassExist(workerEnv, input.academicSessionId, input.classId);

  const enrollment = await resolveEligibleEnrollment(workerEnv, {
    studentId: input.studentId,
    academicSessionId: input.academicSessionId,
    classId: input.classId,
  });

  const { normalizedSubjects, totalObtained, totalMax, percentage } = computeSchoolResultTotals(
    input.subjects
  );

  let gradeLabel = input.gradeLabel ?? null;
  if (gradeLabel === null) {
    const derived = await deriveGradeLabelFromScale(
      dbPerformance,
      input.academicSessionId,
      percentage,
      input.examDate ?? null
    );
    gradeLabel = derived.gradeLabel;
  }

  const id = crypto.randomUUID();
  const timestamp = nowIso();
  const auditStatement = createAuditOutboxStatement(dbPerformance, {
    actorUserId: actorSession?.userId ?? null,
    action: 'CREATE',
    entityType: 'SCHOOL_RESULT',
    entityId: id,
    newValues: {
      academicSessionId: input.academicSessionId,
      classId: input.classId,
      enrollmentId: enrollment.id,
      studentId: input.studentId,
      examName: input.examName,
      termType: input.termType,
      totalObtained,
      totalMax,
      percentage,
      gradeLabel,
      subjectCount: normalizedSubjects.length,
    },
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: timestamp,
  });

  try {
    await createSchoolResultBatch(dbPerformance, {
      result: {
        id,
        academicSessionId: input.academicSessionId,
        classId: input.classId,
        enrollmentId: enrollment.id,
        studentId: input.studentId,
        schoolName: input.schoolName ?? null,
        examName: input.examName,
        termType: input.termType,
        examDate: input.examDate ?? null,
        totalObtained,
        totalMax,
        percentage,
        gradeLabel,
        remarks: input.remarks ?? null,
        recordedByUserId: actorSession.userId,
        updatedByUserId: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      subjects: normalizedSubjects,
      auditStatement,
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new SchoolResultsServiceError(
        'CONFLICT',
        'A school result for this student, term type, and exam name already exists.',
        409
      );
    }
    throw error;
  }

  const created = await findSchoolResultById(dbPerformance, id);
  const [hydrated] = await hydrateSchoolResults(workerEnv, [created]);
  return hydrated;
}

/**
 * Update an existing school result (and optionally replace all subject rows atomically).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {Record<string, unknown>} workerEnv
 * @param {{ userId: string }} actorSession
 * @param {string} schoolResultId
 * @param {Record<string, any>} input
 * @param {{ clientIp?: string | null, ipAddress?: string | null, requestId?: string | null }} [meta]
 */
export async function updateSchoolResultService(
  dbPerformance,
  workerEnv,
  actorSession,
  schoolResultId,
  input,
  meta = {}
) {
  const existing = await findSchoolResultById(dbPerformance, schoolResultId);
  if (!existing) {
    throw new SchoolResultsServiceError('NOT_FOUND', 'School result not found.', 404);
  }

  const subjectsChanged = Object.prototype.hasOwnProperty.call(input, 'subjects');
  const nextExamDate = Object.prototype.hasOwnProperty.call(input, 'examDate')
    ? (input.examDate ?? null)
    : existing.examDate;

  let replaceSubjects = null;
  let nextTotalObtained = existing.totalObtained;
  let nextTotalMax = existing.totalMax;
  let nextPercentage = existing.percentage;

  if (subjectsChanged) {
    const computed = computeSchoolResultTotals(input.subjects);
    replaceSubjects = computed.normalizedSubjects;
    nextTotalObtained = computed.totalObtained;
    nextTotalMax = computed.totalMax;
    nextPercentage = computed.percentage;
  }

  let nextGradeLabel = existing.gradeLabel;
  if (Object.prototype.hasOwnProperty.call(input, 'gradeLabel')) {
    nextGradeLabel = input.gradeLabel ?? null;
  } else if (subjectsChanged) {
    const derived = await deriveGradeLabelFromScale(
      dbPerformance,
      existing.academicSessionId,
      nextPercentage,
      nextExamDate
    );
    if (derived.hasActiveScale) {
      nextGradeLabel = derived.gradeLabel;
    }
  }

  const updatedAt = nowIso();
  const fields = {
    updatedByUserId: actorSession.userId,
    updatedAt,
  };

  if (Object.prototype.hasOwnProperty.call(input, 'schoolName')) {
    fields.schoolName = input.schoolName ?? null;
  }
  if (Object.prototype.hasOwnProperty.call(input, 'examName')) {
    fields.examName = input.examName;
  }
  if (Object.prototype.hasOwnProperty.call(input, 'termType')) {
    fields.termType = input.termType;
  }
  if (Object.prototype.hasOwnProperty.call(input, 'examDate')) {
    fields.examDate = nextExamDate;
  }
  if (Object.prototype.hasOwnProperty.call(input, 'remarks')) {
    fields.remarks = input.remarks ?? null;
  }
  if (subjectsChanged) {
    fields.totalObtained = nextTotalObtained;
    fields.totalMax = nextTotalMax;
    fields.percentage = nextPercentage;
  }
  if (Object.prototype.hasOwnProperty.call(input, 'gradeLabel') || subjectsChanged) {
    fields.gradeLabel = nextGradeLabel;
  }

  const auditStatement = createAuditOutboxStatement(dbPerformance, {
    actorUserId: actorSession?.userId ?? null,
    action: 'UPDATE',
    entityType: 'SCHOOL_RESULT',
    entityId: schoolResultId,
    onlyIfChanged: true,
    oldValues: {
      examName: existing.examName,
      termType: existing.termType,
      totalObtained: existing.totalObtained,
      totalMax: existing.totalMax,
      percentage: existing.percentage,
      gradeLabel: existing.gradeLabel,
      subjectCount: existing.subjects.length,
    },
    newValues: {
      examName: fields.examName ?? existing.examName,
      termType: fields.termType ?? existing.termType,
      totalObtained: nextTotalObtained,
      totalMax: nextTotalMax,
      percentage: nextPercentage,
      gradeLabel: nextGradeLabel,
      subjectCount: replaceSubjects ? replaceSubjects.length : existing.subjects.length,
      subjectsReplaced: subjectsChanged,
    },
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: updatedAt,
  });

  try {
    const batchResult = await updateSchoolResultBatch(dbPerformance, {
      schoolResultId,
      fields,
      replaceSubjects,
      auditStatement,
    });
    if (Number(batchResult?.[0]?.meta?.changes ?? 0) === 0) {
      throw new SchoolResultsServiceError('NOT_FOUND', 'School result not found.', 404);
    }
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new SchoolResultsServiceError(
        'CONFLICT',
        'A school result for this student, term type, and exam name already exists.',
        409
      );
    }
    if (isForeignKeyConstraintError(error)) {
      throw new SchoolResultsServiceError('NOT_FOUND', 'School result not found.', 404);
    }
    throw error;
  }

  const updated = await findSchoolResultById(dbPerformance, schoolResultId);
  const [hydrated] = await hydrateSchoolResults(workerEnv, [updated]);
  return hydrated;
}

/**
 * Delete a school result and its child subject lines atomically (child rows deleted first
 * because `school_result_subjects.school_result_id` uses `ON DELETE RESTRICT`).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbPerformance
 * @param {{ userId: string }} actorSession
 * @param {string} schoolResultId
 * @param {{ clientIp?: string | null, ipAddress?: string | null, requestId?: string | null }} [meta]
 */
export async function deleteSchoolResultService(
  dbPerformance,
  actorSession,
  schoolResultId,
  meta = {}
) {
  const existing = await findSchoolResultById(dbPerformance, schoolResultId);
  if (!existing) {
    throw new SchoolResultsServiceError('NOT_FOUND', 'School result not found.', 404);
  }

  const auditStatement = createAuditOutboxStatement(dbPerformance, {
    actorUserId: actorSession?.userId ?? null,
    action: 'DELETE',
    entityType: 'SCHOOL_RESULT',
    entityId: schoolResultId,
    onlyIfChanged: true,
    oldValues: {
      academicSessionId: existing.academicSessionId,
      classId: existing.classId,
      enrollmentId: existing.enrollmentId,
      studentId: existing.studentId,
      examName: existing.examName,
      termType: existing.termType,
      totalObtained: existing.totalObtained,
      totalMax: existing.totalMax,
      percentage: existing.percentage,
      gradeLabel: existing.gradeLabel,
      subjectCount: existing.subjects.length,
    },
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: nowIso(),
  });

  const batchResult = await deleteSchoolResultBatch(dbPerformance, {
    schoolResultId,
    auditStatement,
  });

  if (Number(batchResult?.[1]?.meta?.changes ?? 0) === 0) {
    throw new SchoolResultsServiceError('NOT_FOUND', 'School result not found.', 404);
  }

  return { id: schoolResultId, deleted: true };
}
