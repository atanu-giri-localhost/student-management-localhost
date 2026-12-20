import { D1_BINDINGS, getDomainDb, resolveWorkerEnv } from '@/lib/cloudflare/bindings';
import { nowIso, todayIsoDate } from '@/lib/dates/format';
import { assertIntegerPaise, sumPaise } from '@/lib/money/format';
import { createAuditOutboxStatement } from '@/modules/audit/audit.service';
import {
  buildCreateBulkInvoiceStatements,
  chunkedInQuery,
  createAdjustmentBatch,
  createAllocationBatch,
  createFeeComponentBatch,
  createFeeStructureBatch,
  createInvoiceBatch,
  createPaymentBatch,
  createReceiptBatch,
  createStudentFeeAssignmentBatch,
  createTeacherPaymentBatch,
  findAdjustmentById,
  findAdjustmentByIdempotencyKey,
  findAdjustmentsByInvoiceId,
  findAllocationsByInvoiceId,
  findClassFeeStructuresForBilling,
  findExistingInvoiceTypesByStudentIds,
  findFeeComponentById,
  findFeeComponentsByIds,
  findFeeStructureById,
  findInvoiceById,
  findInvoicesByIds,
  findPaymentById,
  findPaymentByIdempotencyKey,
  findReceiptById,
  findResolvedFeeItemsForEnrollment,
  findReversalById,
  findReversalByIdempotencyKey,
  findStudentFeeAssignmentById,
  findStudentFeeAssignmentsByEnrollmentIds,
  findTeacherPaymentById,
  findTeacherPaymentByIdempotencyKey,
  getNextTeacherVoucherNumber,
  getStudentBalanceAggregate,
  listAdjustmentsPaginated,
  listAllocationsPaginated,
  listFeeComponentsPaginated,
  listFeeStructuresPaginated,
  listInvoicesPaginated,
  listPaymentsPaginated,
  listReceiptsPaginated,
  listReversalsPaginated,
  listStudentFeeAssignmentsPaginated,
  listTeacherPaymentsPaginated,
  reversePaymentBatch,
  reverseTeacherPaymentBatch,
  updateFeeComponentBatch,
  updateFeeStructureBatch,
  updateStudentFeeAssignmentBatch,
  voidAdjustmentBatch,
} from '@/modules/finance/finance.repository';

const MAX_IN_BIND_PARAMS = 80;
const MAX_FINANCE_BATCH_STATEMENTS = 250;
const IDEMPOTENT_REPLAY_SYMBOL = Symbol.for('sms.finance.idempotentReplay');

export function markIdempotentReplay(record) {
  if (record && typeof record === 'object') {
    Object.defineProperty(record, IDEMPOTENT_REPLAY_SYMBOL, {
      value: true,
      enumerable: false,
      configurable: true,
    });
  }
  return record;
}

export function isIdempotentReplay(record) {
  return Boolean(record && typeof record === 'object' && record[IDEMPOTENT_REPLAY_SYMBOL]);
}

function extractAuditIp(meta) {
  return meta?.ipAddress ?? meta?.clientIp ?? null;
}

async function resolveOptionalDb(workerEnv, bindingName) {
  try {
    const resolvedEnv = workerEnv ?? (await resolveWorkerEnv());
    return getDomainDb(resolvedEnv, bindingName);
  } catch {
    return null;
  }
}

async function resolveOptionalStudentsDb(workerEnv) {
  return await resolveOptionalDb(workerEnv, D1_BINDINGS.STUDENTS);
}

function formatClassLabel(row) {
  if (!row) return null;
  return row.section ? `${row.name} - ${row.section}` : row.name;
}

function formatActorLabel(userRow) {
  if (!userRow) return null;
  if (typeof userRow.email === 'string' && userRow.email.includes('@')) {
    const prefix = userRow.email.split('@')[0].trim();
    if (prefix) return prefix.slice(0, 64);
  }
  if (typeof userRow.phone_normalized === 'string' && userRow.phone_normalized.trim()) {
    const phone = userRow.phone_normalized.trim();
    if (phone.startsWith('+91') && phone.length >= 7) {
      return `+91••••${phone.slice(-4)}`;
    }
    if (phone.startsWith('+') && phone.length >= 6) {
      return `${phone.slice(0, 3)}••••${phone.slice(-4)}`;
    }
    return 'Staff';
  }
  return null;
}

/**
 * Batch-hydrate student names and admission numbers from `DB_STUDENTS` (`<= 80` bind params).
 * Fails soft (returns an empty `Map`) when `DB_STUDENTS` is unavailable during optional read enrichment.
 *
 * @param {Record<string, unknown> | undefined} workerEnv
 * @param {string[]} studentIds
 * @returns {Promise<Map<string, { fullName: string, admissionNumber: string }>>}
 */
export async function hydrateStudentProfiles(workerEnv, studentIds) {
  const map = new Map();
  const uniqueIds = [...new Set((studentIds || []).filter(Boolean))];
  if (uniqueIds.length === 0) return map;

  const dbStudents = await resolveOptionalStudentsDb(workerEnv);
  if (!dbStudents) return map;

  const rows = await chunkedInQuery(dbStudents, {
    ids: uniqueIds,
    chunkSize: MAX_IN_BIND_PARAMS,
    buildStatement: (chunk, placeholders) =>
      dbStudents
        .prepare(
          `SELECT id, full_name, admission_number
           FROM students
           WHERE id IN (${placeholders})`
        )
        .bind(...chunk),
  });
  for (const row of rows) {
    map.set(row.id, {
      fullName: row.full_name,
      admissionNumber: row.admission_number,
    });
  }
  return map;
}

async function hydrateEnrollmentMetadata(workerEnv, enrollmentIds, { includeSession = false } = {}) {
  const map = new Map();
  const uniqueIds = [...new Set((enrollmentIds || []).filter(Boolean))];
  if (uniqueIds.length === 0) return map;

  const dbStudents = await resolveOptionalStudentsDb(workerEnv);
  if (!dbStudents) return map;

  const enrollmentRows = await chunkedInQuery(dbStudents, {
    ids: uniqueIds,
    chunkSize: MAX_IN_BIND_PARAMS,
    buildStatement: (chunk, placeholders) =>
      dbStudents
        .prepare(
          `SELECT id, student_id, class_id, academic_session_id
           FROM enrollments
           WHERE id IN (${placeholders})`
        )
        .bind(...chunk),
  });
  if (enrollmentRows.length === 0) return map;

  const classMap = new Map();
  const sessionMap = new Map();
  const dbAcademics = await resolveOptionalDb(workerEnv, D1_BINDINGS.ACADEMICS);
  if (dbAcademics) {
    const classIds = [...new Set(enrollmentRows.map((r) => r.class_id).filter(Boolean))];
    const sessionIds = includeSession
      ? [...new Set(enrollmentRows.map((r) => r.academic_session_id).filter(Boolean))]
      : [];

    const [classRows, sessionRows] = await Promise.all([
      chunkedInQuery(dbAcademics, {
        ids: classIds,
        chunkSize: MAX_IN_BIND_PARAMS,
        buildStatement: (chunk, placeholders) =>
          dbAcademics
            .prepare(`SELECT id, name, section FROM classes WHERE id IN (${placeholders})`)
            .bind(...chunk),
      }),
      includeSession
        ? chunkedInQuery(dbAcademics, {
            ids: sessionIds,
            chunkSize: MAX_IN_BIND_PARAMS,
            buildStatement: (chunk, placeholders) =>
              dbAcademics
                .prepare(`SELECT id, name FROM academic_sessions WHERE id IN (${placeholders})`)
                .bind(...chunk),
          })
        : Promise.resolve([]),
    ]);

    for (const row of classRows) {
      classMap.set(row.id, formatClassLabel(row));
    }
    for (const row of sessionRows) {
      sessionMap.set(row.id, row.name);
    }
  }

  for (const row of enrollmentRows) {
    map.set(row.id, {
      studentId: row.student_id,
      classId: row.class_id ?? null,
      className: classMap.get(row.class_id) ?? null,
      academicSessionId: row.academic_session_id ?? null,
      sessionName: sessionMap.get(row.academic_session_id) ?? null,
    });
  }
  return map;
}

async function hydrateUserLabels(workerEnv, userIds) {
  const map = new Map();
  const uniqueIds = [...new Set((userIds || []).filter(Boolean))];
  if (uniqueIds.length === 0) return map;

  const dbIdentity = await resolveOptionalDb(workerEnv, D1_BINDINGS.IDENTITY);
  if (!dbIdentity) return map;

  const rows = await chunkedInQuery(dbIdentity, {
    ids: uniqueIds,
    chunkSize: MAX_IN_BIND_PARAMS,
    buildStatement: (chunk, placeholders) =>
      dbIdentity
        .prepare(`SELECT id, email, phone_normalized FROM users WHERE id IN (${placeholders})`)
        .bind(...chunk),
  });
  for (const row of rows) {
    const label = formatActorLabel(row);
    if (label) map.set(row.id, label);
  }
  return map;
}

function attachStudentFields(rows, studentMap) {
  return rows.map((row) => {
    const student = studentMap.get(row.studentId);
    return {
      ...row,
      studentName: student?.fullName ?? null,
      admissionNumber: student?.admissionNumber ?? null,
    };
  });
}

function findInvoicePeriodConflict(existingTypes, requestedType) {
  if (!existingTypes || existingTypes.size === 0) return null;
  if (existingTypes.has(requestedType)) {
    return {
      reason: 'ALREADY_BILLED',
      message: 'An invoice for this student, billing period, and invoice type already exists.',
      existingTypes: [...existingTypes],
    };
  }
  if (
    requestedType === 'COMBINED' &&
    (existingTypes.has('SEPARATE_COACHING') || existingTypes.has('SEPARATE_MESS'))
  ) {
    return {
      reason: 'CONFLICTING_INVOICE_TYPE',
      message:
        'Cannot generate a COMBINED invoice when separate coaching or mess invoices already exist for this billing period.',
      existingTypes: [...existingTypes],
    };
  }
  if (
    (requestedType === 'SEPARATE_COACHING' || requestedType === 'SEPARATE_MESS') &&
    existingTypes.has('COMBINED')
  ) {
    return {
      reason: 'CONFLICTING_INVOICE_TYPE',
      message:
        'Cannot generate a separate invoice when a COMBINED invoice already exists for this billing period.',
      existingTypes: [...existingTypes],
    };
  }
  return null;
}

export class FinanceServiceError extends Error {
  constructor(code, message, status, details = undefined) {
    super(message);
    this.name = 'FinanceServiceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

async function validateAcademicSessionAndClass(workerEnv, academicSessionId, classId) {
  let dbAcademics;
  try {
    dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);
  } catch {
    throw new FinanceServiceError('DB_UNAVAILABLE', 'Academics validation database is unavailable.', 503);
  }
  const [sessionRow, classRow] = await dbAcademics.batch([
    dbAcademics.prepare('SELECT id FROM academic_sessions WHERE id = ? LIMIT 1').bind(academicSessionId),
    dbAcademics.prepare('SELECT id FROM classes WHERE id = ? LIMIT 1').bind(classId),
  ]);
  if (!sessionRow.results?.[0]) {
    throw new FinanceServiceError('VALIDATION_ERROR', 'Academic session does not exist.', 400);
  }
  if (!classRow.results?.[0]) {
    throw new FinanceServiceError('VALIDATION_ERROR', 'Class does not exist.', 400);
  }
}

async function validateStudentAndEnrollment(workerEnv, studentId, enrollmentId) {
  let dbStudents;
  try {
    dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  } catch {
    throw new FinanceServiceError('DB_UNAVAILABLE', 'Students validation database is unavailable.', 503);
  }
  const row = await dbStudents
    .prepare(
      `SELECT id, student_id, academic_session_id, class_id, enrollment_status
       FROM enrollments WHERE id = ? LIMIT 1`
    )
    .bind(enrollmentId)
    .first();
  if (!row) {
    throw new FinanceServiceError('VALIDATION_ERROR', 'Enrollment does not exist.', 400);
  }
  if (studentId && row.student_id !== studentId) {
    throw new FinanceServiceError('VALIDATION_ERROR', 'Enrollment does not belong to the specified student.', 400);
  }
  return {
    id: row.id,
    studentId: row.student_id,
    academicSessionId: row.academic_session_id,
    classId: row.class_id,
    enrollmentStatus: row.enrollment_status,
  };
}

async function validateStudentExists(workerEnv, studentId) {
  let dbStudents;
  try {
    dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  } catch {
    throw new FinanceServiceError('DB_UNAVAILABLE', 'Students validation database is unavailable.', 503);
  }
  const row = await dbStudents.prepare('SELECT id FROM students WHERE id = ? LIMIT 1').bind(studentId).first();
  if (!row) {
    throw new FinanceServiceError('VALIDATION_ERROR', 'Student does not exist.', 400);
  }
}

function rejectAllocationConflict(error) {
  const message = error instanceof Error ? error.message : '';
  if (/ALLOCATION_(PAYMENT_UNAVAILABLE|EXCEEDS_PAYMENT|EXCEEDS_INVOICE)/.test(message)) {
    throw new FinanceServiceError('CONFLICT', 'The payment or invoice balance changed. Refresh and try again.', 409);
  }
}

function rejectAdjustmentConflict(error) {
  const message = error instanceof Error ? error.message : '';
  if (/ADJUSTMENT_(EXCEEDS_INVOICE_TOTAL|BELOW_PAID_AMOUNT)/.test(message)) {
    throw new FinanceServiceError(
      'CONFLICT',
      'Fee adjustment would reduce invoice net payable below paid or zero balance.',
      409
    );
  }
}

function isUniqueConstraintError(error, targetHint) {
  if (!(error instanceof Error) || !error.message.includes('UNIQUE constraint failed')) {
    return false;
  }
  return targetHint ? error.message.includes(targetHint) : true;
}

function assertPaymentIdempotencyMatches(existing, input) {
  const coreMatches =
    existing.studentId === input.studentId &&
    existing.amountPaidPaise === input.amountPaidPaise &&
    existing.paymentMethod === input.paymentMethod &&
    existing.paymentDate === input.paymentDate;

  const refMatches =
    input.transactionReference === undefined ||
    (existing.transactionReference ?? null) === (input.transactionReference ?? null);

  let allocationsMatch = true;
  if (input.allocations !== undefined) {
    // Subset check so later manual POST /allocations do not trigger false 409 on replay.
    const existingCounts = new Map();
    for (const a of existing.allocations || []) {
      const key = `${a.invoiceId}:${a.allocatedAmountPaise}`;
      existingCounts.set(key, (existingCounts.get(key) ?? 0) + 1);
    }
    for (const a of input.allocations) {
      const key = `${a.invoiceId}:${a.allocatedAmountPaise}`;
      const remaining = existingCounts.get(key) ?? 0;
      if (remaining <= 0) {
        allocationsMatch = false;
        break;
      }
      existingCounts.set(key, remaining - 1);
    }
  }

  if (!coreMatches || !refMatches || !allocationsMatch) {
    throw new FinanceServiceError(
      'CONFLICT',
      'Idempotency key has already been used for a different payment.',
      409
    );
  }
}

function generateDocumentNumber(prefix, dateStr) {
  const yyyymm = dateStr.slice(0, 7).replace('-', '');
  const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();
  return `${prefix}-${yyyymm}-${suffix}`;
}

// Fee Components
export async function listFeeComponentsService(dbFinance, query) {
  return await listFeeComponentsPaginated(dbFinance, {
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
}

export async function getFeeComponentByIdService(dbFinance, id) {
  const item = await findFeeComponentById(dbFinance, id);
  if (!item) throw new FinanceServiceError('NOT_FOUND', 'Fee component not found.', 404);
  return item;
}

export async function createFeeComponentService(dbFinance, actorSession, input, meta = {}) {
  const id = crypto.randomUUID();
  const auditStatement = createAuditOutboxStatement(dbFinance, {
    actorUserId: actorSession.userId,
    action: 'CREATE',
    entityType: 'FEE_COMPONENT',
    entityId: id,
    newValues: input,
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: nowIso(),
  });
  try {
    await createFeeComponentBatch(dbFinance, { component: { id, ...input }, auditStatement });
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) {
      throw new FinanceServiceError('CONFLICT', 'A fee component with this code already exists.', 409);
    }
    throw err;
  }
  return await findFeeComponentById(dbFinance, id);
}

export async function updateFeeComponentService(dbFinance, actorSession, id, input, meta = {}) {
  const existing = await getFeeComponentByIdService(dbFinance, id);
  const auditStatement = createAuditOutboxStatement(dbFinance, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'FEE_COMPONENT',
    entityId: id,
    oldValues: existing,
    newValues: input,
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: nowIso(),
  });
  await updateFeeComponentBatch(dbFinance, { id, fields: input, auditStatement });
  return await findFeeComponentById(dbFinance, id);
}

// Fee Structures
export async function listFeeStructuresService(dbFinance, query) {
  return await listFeeStructuresPaginated(dbFinance, {
    academicSessionId: query.academicSessionId,
    classId: query.classId,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
}

export async function getFeeStructureByIdService(dbFinance, id) {
  const item = await findFeeStructureById(dbFinance, id);
  if (!item) throw new FinanceServiceError('NOT_FOUND', 'Fee structure not found.', 404);
  return item;
}

export async function createFeeStructureService(dbFinance, workerEnv, actorSession, input, meta = {}) {
  await validateAcademicSessionAndClass(workerEnv, input.academicSessionId, input.classId);
  await getFeeComponentByIdService(dbFinance, input.feeComponentId);
  assertIntegerPaise(input.defaultAmountPaise, { allowNegative: false, allowZero: true, label: 'defaultAmountPaise' });

  const id = crypto.randomUUID();
  const timestamp = nowIso();
  const effectiveFrom = input.effectiveFrom || timestamp.slice(0, 10);
  const auditStatement = createAuditOutboxStatement(dbFinance, {
    actorUserId: actorSession.userId,
    action: 'CREATE',
    entityType: 'FEE_STRUCTURE',
    entityId: id,
    newValues: { ...input, effectiveFrom },
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: timestamp,
  });

  try {
    await createFeeStructureBatch(dbFinance, {
      structure: { id, ...input, effectiveFrom },
      auditStatement,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) {
      throw new FinanceServiceError('CONFLICT', 'Fee structure already exists for this session, class, and component.', 409);
    }
    throw err;
  }
  return await findFeeStructureById(dbFinance, id);
}

export async function updateFeeStructureService(dbFinance, actorSession, id, input, meta = {}) {
  const existing = await getFeeStructureByIdService(dbFinance, id);
  const auditStatement = createAuditOutboxStatement(dbFinance, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'FEE_STRUCTURE',
    entityId: id,
    oldValues: { defaultAmountPaise: existing.defaultAmountPaise, effectiveFrom: existing.effectiveFrom },
    newValues: input,
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: nowIso(),
  });
  await updateFeeStructureBatch(dbFinance, { id, fields: input, auditStatement });
  return await findFeeStructureById(dbFinance, id);
}

// Student Fee Assignments
export async function listStudentFeeAssignmentsService(dbFinance, query, workerEnv) {
  const result = await listStudentFeeAssignmentsPaginated(dbFinance, {
    enrollmentId: query.enrollmentId,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  if (result.assignments.length === 0) {
    return result;
  }

  const enrollmentMeta = await hydrateEnrollmentMetadata(
    workerEnv,
    result.assignments.map((a) => a.enrollmentId),
    { includeSession: true }
  );
  const studentIds = [...new Set([...enrollmentMeta.values()].map((m) => m.studentId).filter(Boolean))];
  const studentMap = await hydrateStudentProfiles(workerEnv, studentIds);

  return {
    total: result.total,
    assignments: result.assignments.map((a) => {
      const enr = enrollmentMeta.get(a.enrollmentId);
      const student = enr?.studentId ? studentMap.get(enr.studentId) : null;
      return {
        ...a,
        studentId: enr?.studentId ?? null,
        studentName: student?.fullName ?? null,
        admissionNumber: student?.admissionNumber ?? null,
        classId: enr?.classId ?? null,
        className: enr?.className ?? null,
        academicSessionId: enr?.academicSessionId ?? null,
        sessionName: enr?.sessionName ?? null,
      };
    }),
  };
}

export async function getStudentFeeAssignmentByIdService(dbFinance, id, workerEnv) {
  const dbStudents = await resolveOptionalStudentsDb(workerEnv);
  const item = await findStudentFeeAssignmentById(dbFinance, id, dbStudents);
  if (!item) throw new FinanceServiceError('NOT_FOUND', 'Student fee assignment not found.', 404);
  return item;
}

export async function createStudentFeeAssignmentService(dbFinance, workerEnv, actorSession, input, meta = {}) {
  await validateStudentAndEnrollment(workerEnv, null, input.enrollmentId);
  await getFeeComponentByIdService(dbFinance, input.feeComponentId);
  assertIntegerPaise(input.customAmountPaise, { allowNegative: false, allowZero: true, label: 'customAmountPaise' });

  const id = crypto.randomUUID();
  const auditStatement = createAuditOutboxStatement(dbFinance, {
    actorUserId: actorSession.userId,
    action: 'CREATE',
    entityType: 'STUDENT_FEE_ASSIGNMENT',
    entityId: id,
    newValues: input,
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: nowIso(),
  });

  try {
    await createStudentFeeAssignmentBatch(dbFinance, {
      assignment: { id, ...input },
      auditStatement,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) {
      throw new FinanceServiceError('CONFLICT', 'Custom fee assignment already exists for this enrollment and component.', 409);
    }
    throw err;
  }
  const dbStudents = await resolveOptionalStudentsDb(workerEnv);
  return await findStudentFeeAssignmentById(dbFinance, id, dbStudents);
}

export async function updateStudentFeeAssignmentService(dbFinance, actorSession, id, input, meta = {}) {
  const existing = await getStudentFeeAssignmentByIdService(dbFinance, id, meta?.workerEnv);
  const auditStatement = createAuditOutboxStatement(dbFinance, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'STUDENT_FEE_ASSIGNMENT',
    entityId: id,
    oldValues: { customAmountPaise: existing.customAmountPaise, reason: existing.reason },
    newValues: input,
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: nowIso(),
  });
  await updateStudentFeeAssignmentBatch(dbFinance, { id, fields: input, auditStatement });
  const dbStudents = await resolveOptionalStudentsDb(meta?.workerEnv);
  return await findStudentFeeAssignmentById(dbFinance, id, dbStudents);
}

// Invoices
export async function listInvoicesService(dbFinance, query, workerEnv) {
  let enrollmentIds;
  if (query.classId || query.academicSessionId) {
    const resolvedEnv = workerEnv ?? (await resolveWorkerEnv());
    let dbStudents;
    try {
      dbStudents = getDomainDb(resolvedEnv, D1_BINDINGS.STUDENTS);
    } catch {
      throw new FinanceServiceError('DB_UNAVAILABLE', 'Students validation database is unavailable.', 503);
    }
    const whereEnr = [];
    const enrParams = [];
    if (query.classId) {
      whereEnr.push('class_id = ?');
      enrParams.push(query.classId);
    }
    if (query.academicSessionId) {
      whereEnr.push('academic_session_id = ?');
      enrParams.push(query.academicSessionId);
    }
    if (query.studentId) {
      whereEnr.push('student_id = ?');
      enrParams.push(query.studentId);
    }
    if (query.enrollmentId) {
      whereEnr.push('id = ?');
      enrParams.push(query.enrollmentId);
    }
    const enrRes = await dbStudents
      .prepare(`SELECT id FROM enrollments WHERE ${whereEnr.join(' AND ')}`)
      .bind(...enrParams)
      .all();
    enrollmentIds = (enrRes.results || []).map((r) => r.id);
    if (enrollmentIds.length === 0) {
      return { total: 0, totalOutstandingPaise: 0, invoices: [] };
    }
  }

  const result = await listInvoicesPaginated(dbFinance, {
    studentId: query.studentId,
    enrollmentId: query.enrollmentId,
    enrollmentIds,
    overdue: query.overdue,
    onlyOutstanding: query.onlyOutstanding,
    today: query.today,
    status: query.status,
    billingYear: query.billingYear,
    billingMonth: query.billingMonth,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });

  if (result.invoices.length === 0) {
    return result;
  }

  const [studentMap, enrollmentMeta] = await Promise.all([
    hydrateStudentProfiles(
      workerEnv,
      result.invoices.map((i) => i.studentId)
    ),
    hydrateEnrollmentMetadata(
      workerEnv,
      result.invoices.map((i) => i.enrollmentId)
    ),
  ]);

  return {
    total: result.total,
    totalOutstandingPaise: result.totalOutstandingPaise,
    invoices: result.invoices.map((inv) => {
      const student = studentMap.get(inv.studentId);
      const enr = enrollmentMeta.get(inv.enrollmentId);
      return {
        ...inv,
        studentName: student?.fullName ?? null,
        admissionNumber: student?.admissionNumber ?? null,
        classId: enr?.classId ?? null,
        className: enr?.className ?? null,
      };
    }),
  };
}

export async function getInvoiceByIdService(dbFinance, id) {
  const inv = await findInvoiceById(dbFinance, id);
  if (!inv) throw new FinanceServiceError('NOT_FOUND', 'Invoice not found.', 404);
  return inv;
}

/**
 * Fetch an invoice with its line items, payment allocations, fee adjustments,
 * and hydrated student/class labels in bounded parallel queries.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbFinance
 * @param {Record<string, unknown> | undefined} workerEnv
 * @param {string} invoiceId
 */
export async function getInvoiceDetailWithLedgerService(dbFinance, workerEnv, invoiceId) {
  const [invoice, allocations, adjustments] = await Promise.all([
    findInvoiceById(dbFinance, invoiceId),
    findAllocationsByInvoiceId(dbFinance, invoiceId),
    findAdjustmentsByInvoiceId(dbFinance, invoiceId),
  ]);
  if (!invoice) throw new FinanceServiceError('NOT_FOUND', 'Invoice not found.', 404);

  const [studentMap, enrollmentMeta] = await Promise.all([
    hydrateStudentProfiles(workerEnv, [invoice.studentId]),
    hydrateEnrollmentMetadata(workerEnv, [invoice.enrollmentId]),
  ]);
  const student = studentMap.get(invoice.studentId);
  const enr = enrollmentMeta.get(invoice.enrollmentId);

  return {
    ...invoice,
    studentName: student?.fullName ?? null,
    admissionNumber: student?.admissionNumber ?? null,
    classId: enr?.classId ?? null,
    className: enr?.className ?? null,
    items: invoice.items || [],
    allocations,
    adjustments,
  };
}

export async function generateInvoiceService(dbFinance, workerEnv, actorSession, input, meta = {}) {
  const enrollment = await validateStudentAndEnrollment(workerEnv, input.studentId, input.enrollmentId);
  if (enrollment.enrollmentStatus !== 'ACTIVE') {
    throw new FinanceServiceError('VALIDATION_ERROR', 'Invoices can only be generated for ACTIVE enrollments.', 400);
  }

  const existingTypesMap = await findExistingInvoiceTypesByStudentIds(dbFinance, {
    studentIds: [input.studentId],
    billingMonth: input.billingMonth,
    billingYear: input.billingYear,
  });
  const conflict = findInvoicePeriodConflict(existingTypesMap.get(input.studentId), input.invoiceType);
  if (conflict) {
    throw new FinanceServiceError('CONFLICT', conflict.message, 409, {
      reason: conflict.reason,
      existingTypes: conflict.existingTypes,
    });
  }

  let itemsToInsert;
  if (Array.isArray(input.items) && input.items.length > 0) {
    const componentMap = await findFeeComponentsByIds(
      dbFinance,
      input.items.map((item) => item.feeComponentId)
    );
    for (const item of input.items) {
      const comp = componentMap.get(item.feeComponentId);
      if (!comp) {
        throw new FinanceServiceError('NOT_FOUND', 'Fee component not found.', 404);
      }
      if (input.invoiceType === 'SEPARATE_COACHING' && comp.code !== 'COACHING') {
        throw new FinanceServiceError(
          'VALIDATION_ERROR',
          'SEPARATE_COACHING invoices can only include COACHING fee components.',
          400
        );
      }
      if (input.invoiceType === 'SEPARATE_MESS' && comp.code !== 'MESS') {
        throw new FinanceServiceError(
          'VALIDATION_ERROR',
          'SEPARATE_MESS invoices can only include MESS fee components.',
          400
        );
      }
      assertIntegerPaise(item.amountPaise, { allowNegative: false, allowZero: true, label: 'amountPaise' });
    }
    itemsToInsert = input.items.map((item) => ({
      id: crypto.randomUUID(),
      feeComponentId: item.feeComponentId,
      description: item.description,
      amountPaise: item.amountPaise,
    }));
  } else {
    const resolved = await findResolvedFeeItemsForEnrollment(dbFinance, {
      academicSessionId: enrollment.academicSessionId,
      classId: enrollment.classId,
      enrollmentId: enrollment.id,
      invoiceType: input.invoiceType,
    });
    if (resolved.length === 0) {
      throw new FinanceServiceError(
        'VALIDATION_ERROR',
        'No fee structures configured for this enrollment class and session.',
        400
      );
    }
    const monthStr = `${input.billingYear}-${String(input.billingMonth).padStart(2, '0')}`;
    itemsToInsert = resolved.map((r) => ({
      id: crypto.randomUUID(),
      feeComponentId: r.fee_component_id,
      description: `${r.component_name} - ${monthStr}`,
      amountPaise: Number(r.amount_paise),
    }));
  }

  const totalAmountPaise = sumPaise(itemsToInsert.map((i) => i.amountPaise));
  const status = totalAmountPaise === 0 ? 'PAID' : 'UNPAID';
  const timestamp = nowIso();
  const invoiceId = crypto.randomUUID();
  const billingDatePrefix = `${input.billingYear}-${String(input.billingMonth).padStart(2, '0')}-01`;

  for (let attempt = 0; attempt < 3; attempt++) {
    const invoiceNumber = generateDocumentNumber('INV', billingDatePrefix);
    const auditStatement = createAuditOutboxStatement(dbFinance, {
      actorUserId: actorSession.userId,
      action: 'CREATE',
      entityType: 'INVOICE',
      entityId: invoiceId,
      onlyIfChanged: true,
      newValues: {
        invoiceNumber,
        studentId: input.studentId,
        billingMonth: input.billingMonth,
        billingYear: input.billingYear,
        invoiceType: input.invoiceType,
        totalAmountPaise,
      },
      ipAddress: extractAuditIp(meta),
      requestId: meta?.requestId ?? null,
      createdAt: timestamp,
    });

    try {
      const batchResults = await createInvoiceBatch(dbFinance, {
        invoice: {
          id: invoiceId,
          invoiceNumber,
          studentId: input.studentId,
          enrollmentId: input.enrollmentId,
          billingMonth: input.billingMonth,
          billingYear: input.billingYear,
          invoiceType: input.invoiceType,
          totalAmountPaise,
          dueDate: input.dueDate,
          status,
          createdAt: timestamp,
        },
        items: itemsToInsert,
        auditStatement,
      });

      if (Number(batchResults?.[0]?.meta?.changes ?? 0) === 0) {
        const latestTypes = await findExistingInvoiceTypesByStudentIds(dbFinance, {
          studentIds: [input.studentId],
          billingMonth: input.billingMonth,
          billingYear: input.billingYear,
        });
        const raceConflict = findInvoicePeriodConflict(
          latestTypes.get(input.studentId),
          input.invoiceType
        );
        throw new FinanceServiceError(
          'CONFLICT',
          raceConflict?.message ??
            'An invoice for this student, billing period, and invoice type already exists.',
          409,
          raceConflict
            ? { reason: raceConflict.reason, existingTypes: raceConflict.existingTypes }
            : undefined
        );
      }

      return await findInvoiceById(dbFinance, invoiceId);
    } catch (err) {
      if (isUniqueConstraintError(err, 'invoices.invoice_number')) {
        if (attempt < 2) continue;
        throw new FinanceServiceError(
          'CONFLICT',
          'Unable to allocate a unique invoice number. Please retry.',
          409
        );
      }
      if (
        isUniqueConstraintError(err, 'invoices.student_id') ||
        isUniqueConstraintError(err, 'billing_month') ||
        isUniqueConstraintError(err, 'invoice_type')
      ) {
        throw new FinanceServiceError(
          'CONFLICT',
          'An invoice for this student, billing period, and invoice type already exists.',
          409
        );
      }
      throw err;
    }
  }

  throw new FinanceServiceError(
    'CONFLICT',
    'Unable to allocate a unique invoice number. Please retry.',
    409
  );
}

export async function generateBulkInvoicesService(dbFinance, workerEnv, actorSession, input, meta = {}) {
  await validateAcademicSessionAndClass(workerEnv, input.academicSessionId, input.classId);

  let dbStudents;
  try {
    dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  } catch {
    throw new FinanceServiceError('DB_UNAVAILABLE', 'Students validation database is unavailable.', 503);
  }

  let requestedStudentIds = null;
  let rawEnrollments;
  if (Array.isArray(input.studentIds) && input.studentIds.length > 0) {
    requestedStudentIds = [...new Set(input.studentIds)];
    rawEnrollments = await chunkedInQuery(dbStudents, {
      ids: requestedStudentIds,
      chunkSize: MAX_IN_BIND_PARAMS,
      buildStatement: (chunk, placeholders) =>
        dbStudents
          .prepare(
            `SELECT id, student_id
             FROM enrollments
             WHERE academic_session_id = ?
               AND class_id = ?
               AND enrollment_status = 'ACTIVE'
               AND student_id IN (${placeholders})
             ORDER BY created_at ASC`
          )
          .bind(input.academicSessionId, input.classId, ...chunk),
    });
  } else {
    const res = await dbStudents
      .prepare(
        `SELECT id, student_id
         FROM enrollments
         WHERE academic_session_id = ?
           AND class_id = ?
           AND enrollment_status = 'ACTIVE'
         ORDER BY created_at ASC`
      )
      .bind(input.academicSessionId, input.classId)
      .all();
    rawEnrollments = res.results || [];
  }

  const enrollments = [];
  const seenEnrollmentStudents = new Set();
  for (const row of rawEnrollments) {
    if (seenEnrollmentStudents.has(row.student_id)) continue;
    seenEnrollmentStudents.add(row.student_id);
    enrollments.push({ id: row.id, studentId: row.student_id });
  }

  const unmatchedStudentIds = requestedStudentIds
    ? requestedStudentIds.filter((id) => !seenEnrollmentStudents.has(id))
    : [];

  if (enrollments.length === 0) {
    return {
      generatedCount: 0,
      skippedCount: 0,
      unmatchedStudentIds,
      skipped: [],
      invoices: [],
    };
  }

  const feeStructures = await findClassFeeStructuresForBilling(dbFinance, {
    academicSessionId: input.academicSessionId,
    classId: input.classId,
    invoiceType: input.invoiceType,
  });
  if (feeStructures.length === 0) {
    throw new FinanceServiceError(
      'VALIDATION_ERROR',
      'No fee structures configured for this class, session, and invoice type.',
      400
    );
  }

  const existingTypesByStudent = await findExistingInvoiceTypesByStudentIds(dbFinance, {
    studentIds: enrollments.map((e) => e.studentId),
    billingMonth: input.billingMonth,
    billingYear: input.billingYear,
  });

  const toGenerate = [];
  const skipped = [];
  let skippedCount = 0;
  for (const enr of enrollments) {
    const conflict = findInvoicePeriodConflict(
      existingTypesByStudent.get(enr.studentId),
      input.invoiceType
    );
    if (conflict) {
      skippedCount += 1;
      skipped.push({
        studentId: enr.studentId,
        reason: conflict.reason,
        existingTypes: conflict.existingTypes,
      });
    } else {
      toGenerate.push(enr);
    }
  }

  if (toGenerate.length === 0) {
    return {
      generatedCount: 0,
      skippedCount,
      unmatchedStudentIds,
      skipped,
      invoices: [],
    };
  }

  const overrides = await findStudentFeeAssignmentsByEnrollmentIds(
    dbFinance,
    toGenerate.map((e) => e.id)
  );

  const timestamp = nowIso();
  const today = todayIsoDate();
  const monthStr = `${input.billingYear}-${String(input.billingMonth).padStart(2, '0')}`;
  const billingDatePrefix = `${monthStr}-01`;
  const usedNumbers = new Set();
  const auditIp = extractAuditIp(meta);
  const requestId = meta?.requestId ?? null;

  const allocateUniqueInvoiceNumber = () => {
    let invoiceNumber = generateDocumentNumber('INV', billingDatePrefix);
    while (usedNumbers.has(invoiceNumber)) {
      invoiceNumber = generateDocumentNumber('INV', billingDatePrefix);
    }
    usedNumbers.add(invoiceNumber);
    return invoiceNumber;
  };

  const generatedInvoices = [];
  let currentEntries = [];
  let currentStatementCount = 0;
  let chunkIndex = 0;

  const buildChunkBatch = (entries) => {
    const statements = [];
    const batchMeta = [];
    for (const entry of entries) {
      const invoiceNumber = allocateUniqueInvoiceNumber();
      const invoiceRecord = {
        id: entry.invoiceId,
        invoiceNumber,
        studentId: entry.enr.studentId,
        enrollmentId: entry.enr.id,
        billingMonth: input.billingMonth,
        billingYear: input.billingYear,
        invoiceType: input.invoiceType,
        totalAmountPaise: entry.totalAmountPaise,
        dueDate: input.dueDate,
        status: entry.status,
        createdAt: timestamp,
      };
      const auditStatement = createAuditOutboxStatement(dbFinance, {
        actorUserId: actorSession.userId,
        action: 'CREATE',
        entityType: 'INVOICE',
        entityId: entry.invoiceId,
        onlyIfChanged: true,
        newValues: {
          invoiceNumber,
          studentId: entry.enr.studentId,
          enrollmentId: entry.enr.id,
          billingMonth: input.billingMonth,
          billingYear: input.billingYear,
          invoiceType: input.invoiceType,
          totalAmountPaise: entry.totalAmountPaise,
          bulk: true,
        },
        ipAddress: auditIp,
        requestId,
        createdAt: timestamp,
      });
      const stmts = buildCreateBulkInvoiceStatements(dbFinance, {
        invoice: invoiceRecord,
        items: entry.items,
        auditStatement,
      });
      batchMeta.push({
        invoiceStmtIndex: statements.length,
        payload: {
          ...invoiceRecord,
          paidPaise: 0,
          adjustmentsPaise: 0,
          netPayablePaise: entry.totalAmountPaise,
          outstandingPaise: entry.totalAmountPaise,
          isOverdue: entry.totalAmountPaise > 0 && input.dueDate < today,
          items: entry.items.map((it) => ({
            id: it.id,
            feeComponentId: it.feeComponentId,
            componentCode: it.componentCode,
            componentName: it.componentName,
            description: it.description,
            amountPaise: it.amountPaise,
          })),
        },
      });
      statements.push(...stmts);
    }
    return { statements, batchMeta };
  };

  const flushBatch = async () => {
    if (currentEntries.length === 0) return;
    const entriesToFlush = currentEntries;
    const failedChunkIndex = chunkIndex;
    currentEntries = [];
    currentStatementCount = 0;

    for (let attempt = 0; attempt < 3; attempt++) {
      const { statements, batchMeta } = buildChunkBatch(entriesToFlush);
      try {
        const results = await dbFinance.batch(statements);
        for (const metaEntry of batchMeta) {
          const inserted = Number(results?.[metaEntry.invoiceStmtIndex]?.meta?.changes ?? 0) === 1;
          if (inserted) {
            generatedInvoices.push(metaEntry.payload);
          } else {
            skippedCount += 1;
            skipped.push({
              studentId: metaEntry.payload.studentId,
              reason: 'CONFLICTING_OR_ALREADY_BILLED',
              existingTypes: [],
            });
          }
        }
        chunkIndex += 1;
        return;
      } catch (err) {
        if (isUniqueConstraintError(err, 'invoices.invoice_number') && attempt < 2) {
          continue;
        }
        const status = isUniqueConstraintError(err, 'invoices.invoice_number') ? 409 : 500;
        const code = status === 409 ? 'CONFLICT' : 'PARTIAL_FAILURE';
        throw new FinanceServiceError(
          code,
          generatedInvoices.length > 0
            ? `Bulk invoice generation stopped at chunk ${failedChunkIndex} after creating ${generatedInvoices.length} invoice(s).`
            : 'Bulk invoice generation failed while writing invoices.',
          status,
          {
            createdCount: generatedInvoices.length,
            failedChunkIndex,
          }
        );
      }
    }
  };

  for (const enr of toGenerate) {
    const items = feeStructures.map((fs) => {
      const overrideKey = `${enr.id}:${fs.feeComponentId}`;
      const amountPaise = overrides.has(overrideKey)
        ? overrides.get(overrideKey)
        : fs.defaultAmountPaise;
      assertIntegerPaise(amountPaise, { allowNegative: false, allowZero: true, label: 'amountPaise' });
      return {
        id: crypto.randomUUID(),
        feeComponentId: fs.feeComponentId,
        componentCode: fs.componentCode,
        componentName: fs.componentName,
        description: `${fs.componentName} - ${monthStr}`,
        amountPaise,
      };
    });

    const entryStatementCount = items.length + 2;
    if (
      currentEntries.length > 0 &&
      currentStatementCount + entryStatementCount > MAX_FINANCE_BATCH_STATEMENTS
    ) {
      await flushBatch();
    }

    const totalAmountPaise = sumPaise(items.map((i) => i.amountPaise));
    currentEntries.push({
      enr,
      items,
      totalAmountPaise,
      status: totalAmountPaise === 0 ? 'PAID' : 'UNPAID',
      invoiceId: crypto.randomUUID(),
    });
    currentStatementCount += entryStatementCount;
  }

  await flushBatch();

  return {
    generatedCount: generatedInvoices.length,
    skippedCount,
    unmatchedStudentIds,
    skipped,
    invoices: generatedInvoices,
  };
}

// Payments & Allocations
export async function listPaymentsService(dbFinance, query, workerEnv) {
  const result = await listPaymentsPaginated(dbFinance, {
    studentId: query.studentId,
    status: query.status,
    paymentMethod: query.paymentMethod,
    fromDate: query.fromDate,
    toDate: query.toDate,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  if (result.payments.length === 0) return result;
  const studentMap = await hydrateStudentProfiles(
    workerEnv,
    result.payments.map((p) => p.studentId)
  );
  return {
    total: result.total,
    totalCollectedPaise: result.totalCollectedPaise,
    payments: attachStudentFields(result.payments, studentMap),
  };
}

export async function getPaymentByIdService(dbFinance, id) {
  const payment = await findPaymentById(dbFinance, id);
  if (!payment) throw new FinanceServiceError('NOT_FOUND', 'Payment not found.', 404);
  return payment;
}

export async function createPaymentService(dbFinance, workerEnv, actorSession, input, meta = {}) {
  assertIntegerPaise(input.amountPaidPaise, { allowNegative: false, allowZero: false, label: 'amountPaidPaise' });

  // Check idempotency before cross-D1 DB_STUDENTS validation so retries replay safely.
  if (input.idempotencyKey) {
    const existing = await findPaymentByIdempotencyKey(dbFinance, input.idempotencyKey);
    if (existing) {
      assertPaymentIdempotencyMatches(existing, input);
      return { payment: existing, idempotentReplay: true };
    }
  }

  await validateStudentExists(workerEnv, input.studentId);

  const requestedAllocations = input.allocations || [];
  const seenInvoices = new Set();
  for (const alloc of requestedAllocations) {
    if (seenInvoices.has(alloc.invoiceId)) {
      throw new FinanceServiceError('VALIDATION_ERROR', 'Duplicate invoiceId in payment allocations.', 400);
    }
    seenInvoices.add(alloc.invoiceId);
    assertIntegerPaise(alloc.allocatedAmountPaise, { allowNegative: false, allowZero: false, label: 'allocatedAmountPaise' });
  }

  const totalAllocated = sumPaise(requestedAllocations.map((a) => a.allocatedAmountPaise));
  if (totalAllocated > input.amountPaidPaise) {
    throw new FinanceServiceError('VALIDATION_ERROR', 'Total allocated amount cannot exceed amountPaidPaise.', 400);
  }

  if (requestedAllocations.length > 0) {
    const invoiceMap = await findInvoicesByIds(dbFinance, [...seenInvoices]);
    for (const alloc of requestedAllocations) {
      const inv = invoiceMap.get(alloc.invoiceId);
      if (!inv) {
        throw new FinanceServiceError('NOT_FOUND', 'Invoice not found.', 404);
      }
      if (inv.studentId !== input.studentId) {
        throw new FinanceServiceError('VALIDATION_ERROR', 'Allocated invoice does not belong to the payment student.', 400);
      }
      if (alloc.allocatedAmountPaise > inv.outstandingPaise) {
        throw new FinanceServiceError(
          'CONFLICT',
          `Allocation (${alloc.allocatedAmountPaise}) exceeds invoice outstanding balance (${inv.outstandingPaise}).`,
          409
        );
      }
    }
  }

  const timestamp = nowIso();
  const paymentId = crypto.randomUUID();
  const allocations = requestedAllocations.map((a) => ({
    id: crypto.randomUUID(),
    invoiceId: a.invoiceId,
    allocatedAmountPaise: a.allocatedAmountPaise,
  }));

  for (let attempt = 0; attempt < 3; attempt++) {
    const receipt = input.issueReceipt
      ? {
          id: crypto.randomUUID(),
          receiptNumber: generateDocumentNumber('REC', input.paymentDate),
          issuedDate: input.paymentDate,
          createdAt: timestamp,
        }
      : null;

    const auditStatement = createAuditOutboxStatement(dbFinance, {
      actorUserId: actorSession.userId,
      action: allocations.length > 0 ? 'ALLOCATION' : 'CREATE',
      entityType: 'PAYMENT',
      entityId: paymentId,
      newValues: {
        studentId: input.studentId,
        amountPaidPaise: input.amountPaidPaise,
        paymentMethod: input.paymentMethod,
        receiptNumber: receipt?.receiptNumber ?? null,
        allocatedInvoiceIds: allocations.map((a) => a.invoiceId),
      },
      ipAddress: extractAuditIp(meta),
      requestId: meta?.requestId ?? null,
      createdAt: timestamp,
    });

    try {
      await createPaymentBatch(dbFinance, {
        payment: {
          id: paymentId,
          studentId: input.studentId,
          amountPaidPaise: input.amountPaidPaise,
          paymentMethod: input.paymentMethod,
          transactionReference: input.transactionReference ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          paymentDate: input.paymentDate,
          notes: input.notes ?? null,
          recordedByUserId: actorSession.userId,
          createdAt: timestamp,
        },
        allocations,
        receipt,
        auditStatement,
      });
      return { payment: await findPaymentById(dbFinance, paymentId), idempotentReplay: false };
    } catch (err) {
      if (isUniqueConstraintError(err, 'receipts.receipt_number') && attempt < 2) {
        continue;
      }
      if (isUniqueConstraintError(err) && input.idempotencyKey) {
        const existing = await findPaymentByIdempotencyKey(dbFinance, input.idempotencyKey);
        if (existing) {
          assertPaymentIdempotencyMatches(existing, input);
          return { payment: existing, idempotentReplay: true };
        }
      }
      rejectAllocationConflict(err);
      if (isUniqueConstraintError(err)) {
        throw new FinanceServiceError('CONFLICT', 'Payment conflicted with an existing record.', 409);
      }
      throw err;
    }
  }

  throw new FinanceServiceError('CONFLICT', 'Unable to allocate unique receipt number for payment.', 409);
}

export async function listAllocationsService(dbFinance, query) {
  return await listAllocationsPaginated(dbFinance, {
    paymentId: query.paymentId,
    invoiceId: query.invoiceId,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
}

export async function createAllocationService(dbFinance, actorSession, input, meta = {}) {
  assertIntegerPaise(input.allocatedAmountPaise, { allowNegative: false, allowZero: false, label: 'allocatedAmountPaise' });
  const payment = await getPaymentByIdService(dbFinance, input.paymentId);
  if (payment.status !== 'POSTED') {
    throw new FinanceServiceError('CONFLICT', 'Cannot allocate a reversed payment.', 409);
  }
  if (input.allocatedAmountPaise > payment.unallocatedPaise) {
    throw new FinanceServiceError(
      'CONFLICT',
      `Allocation exceeds remaining unallocated payment amount (${payment.unallocatedPaise}).`,
      409
    );
  }

  const invoice = await getInvoiceByIdService(dbFinance, input.invoiceId);
  if (invoice.studentId !== payment.studentId) {
    throw new FinanceServiceError('VALIDATION_ERROR', 'Invoice and payment must belong to the same student.', 400);
  }
  if (input.allocatedAmountPaise > invoice.outstandingPaise) {
    throw new FinanceServiceError(
      'CONFLICT',
      `Allocation exceeds invoice outstanding balance (${invoice.outstandingPaise}).`,
      409
    );
  }

  const timestamp = nowIso();
  const allocationId = crypto.randomUUID();

  const auditStatement = createAuditOutboxStatement(dbFinance, {
    actorUserId: actorSession.userId,
    action: 'ALLOCATION',
    entityType: 'PAYMENT_ALLOCATION',
    entityId: allocationId,
    newValues: input,
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: timestamp,
  });

  try {
    await createAllocationBatch(dbFinance, {
      allocation: {
        id: allocationId,
        paymentId: input.paymentId,
        invoiceId: input.invoiceId,
        allocatedAmountPaise: input.allocatedAmountPaise,
        createdAt: timestamp,
      },
      auditStatement,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) {
      throw new FinanceServiceError('CONFLICT', 'This payment already has an allocation for the specified invoice.', 409);
    }
    rejectAllocationConflict(err);
    throw err;
  }

  const updatedInvoice = await getInvoiceByIdService(dbFinance, invoice.id);
  return {
    id: allocationId,
    paymentId: input.paymentId,
    invoiceId: input.invoiceId,
    allocatedAmountPaise: input.allocatedAmountPaise,
    createdAt: timestamp,
    invoice: updatedInvoice,
  };
}

// Fee Adjustments
export async function listAdjustmentsService(dbFinance, query, workerEnv) {
  const result = await listAdjustmentsPaginated(dbFinance, {
    studentId: query.studentId,
    invoiceId: query.invoiceId,
    status: query.status,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  if (result.adjustments.length === 0) return result;
  const studentMap = await hydrateStudentProfiles(
    workerEnv,
    result.adjustments.map((a) => a.studentId)
  );
  return {
    total: result.total,
    adjustments: attachStudentFields(result.adjustments, studentMap),
  };
}

export async function getAdjustmentByIdService(dbFinance, id) {
  const item = await findAdjustmentById(dbFinance, id);
  if (!item) throw new FinanceServiceError('NOT_FOUND', 'Fee adjustment not found.', 404);
  return item;
}

function assertAdjustmentIdempotencyMatches(existing, input) {
  const matches =
    existing.studentId === input.studentId &&
    existing.enrollmentId === input.enrollmentId &&
    existing.invoiceId === input.invoiceId &&
    existing.adjustmentType === input.adjustmentType &&
    existing.amountPaise === input.amountPaise &&
    (existing.feeComponentId ?? null) === (input.feeComponentId ?? null);

  if (!matches) {
    throw new FinanceServiceError(
      'CONFLICT',
      'Idempotency key has already been used for a different fee adjustment.',
      409
    );
  }
}

export async function createAdjustmentService(dbFinance, workerEnv, actorSession, input, meta = {}) {
  assertIntegerPaise(input.amountPaise, { allowNegative: true, allowZero: false, label: 'amountPaise' });

  // Check idempotency before cross-D1 DB_STUDENTS validation so retries replay safely.
  if (input.idempotencyKey) {
    const existingByKey = await findAdjustmentByIdempotencyKey(dbFinance, input.idempotencyKey);
    if (existingByKey) {
      assertAdjustmentIdempotencyMatches(existingByKey, input);
      return markIdempotentReplay(existingByKey);
    }
  }

  await validateStudentAndEnrollment(workerEnv, input.studentId, input.enrollmentId);

  const invoice = await getInvoiceByIdService(dbFinance, input.invoiceId);
  if (invoice.studentId !== input.studentId) {
    throw new FinanceServiceError('VALIDATION_ERROR', 'Invoice does not belong to the specified student.', 400);
  }
  if (invoice.enrollmentId !== input.enrollmentId) {
    throw new FinanceServiceError('VALIDATION_ERROR', 'Invoice does not belong to the specified enrollment.', 400);
  }
  if (input.feeComponentId) {
    const onInvoice = (invoice.items || []).some((it) => it.feeComponentId === input.feeComponentId);
    if (!onInvoice) {
      throw new FinanceServiceError(
        'VALIDATION_ERROR',
        'Specified fee component is not present on this invoice.',
        400
      );
    }
  }

  const projectedNetPaise = invoice.totalAmountPaise + invoice.adjustmentsPaise + input.amountPaise;
  if (projectedNetPaise < 0 || projectedNetPaise < invoice.paidPaise) {
    throw new FinanceServiceError(
      'CONFLICT',
      'Fee adjustment would reduce invoice net payable below paid or zero balance.',
      409
    );
  }

  const timestamp = nowIso();
  const adjustmentId = crypto.randomUUID();

  const auditStatement = createAuditOutboxStatement(dbFinance, {
    actorUserId: actorSession.userId,
    action: 'CREATE',
    entityType: 'FEE_ADJUSTMENT',
    entityId: adjustmentId,
    newValues: input,
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: timestamp,
  });

  try {
    await createAdjustmentBatch(dbFinance, {
      adjustment: {
        id: adjustmentId,
        ...input,
        approvedByUserId: actorSession.userId,
        requestId: meta?.requestId ?? null,
        createdAt: timestamp,
      },
      auditStatement,
    });
  } catch (err) {
    if (isUniqueConstraintError(err) && input.idempotencyKey) {
      const existingByKey = await findAdjustmentByIdempotencyKey(dbFinance, input.idempotencyKey);
      if (existingByKey) {
        assertAdjustmentIdempotencyMatches(existingByKey, input);
        return markIdempotentReplay(existingByKey);
      }
    }
    if (isUniqueConstraintError(err)) {
      throw new FinanceServiceError('CONFLICT', 'Duplicate fee adjustment idempotency key.', 409);
    }
    rejectAdjustmentConflict(err);
    throw err;
  }

  return await findAdjustmentById(dbFinance, adjustmentId);
}

export async function voidAdjustmentService(dbFinance, actorSession, id, voidReason, meta = {}) {
  const existing = await getAdjustmentByIdService(dbFinance, id);
  if (existing.status === 'VOIDED') {
    throw new FinanceServiceError('CONFLICT', 'Fee adjustment is already voided.', 409);
  }

  const invoice = await getInvoiceByIdService(dbFinance, existing.invoiceId);
  const projectedNetPaise = invoice.totalAmountPaise + invoice.adjustmentsPaise - existing.amountPaise;
  if (projectedNetPaise < 0 || projectedNetPaise < invoice.paidPaise) {
    throw new FinanceServiceError(
      'CONFLICT',
      'Cannot void adjustment because resulting net payable would be less than paid or zero balance.',
      409
    );
  }

  const timestamp = nowIso();

  const auditStatement = createAuditOutboxStatement(dbFinance, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    onlyIfChanged: true,
    entityType: 'FEE_ADJUSTMENT',
    entityId: id,
    oldValues: { status: 'POSTED' },
    newValues: { status: 'VOIDED', voidReason },
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: timestamp,
  });

  let voided;
  try {
    [voided] = await voidAdjustmentBatch(dbFinance, {
      id,
      voidedByUserId: actorSession.userId,
      voidedAt: timestamp,
      voidReason,
      auditStatement,
    });
  } catch (err) {
    rejectAdjustmentConflict(err);
    throw err;
  }

  if (voided.meta.changes === 0) {
    throw new FinanceServiceError('CONFLICT', 'Fee adjustment is already voided.', 409);
  }
  return await findAdjustmentById(dbFinance, id);
}

// Payment Reversals (1:1 Full Reversal Only)
export async function listReversalsService(dbFinance, query, workerEnv) {
  const result = await listReversalsPaginated(dbFinance, {
    paymentId: query.paymentId,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  if (result.reversals.length === 0) return result;

  const [studentMap, userLabelMap] = await Promise.all([
    hydrateStudentProfiles(
      workerEnv,
      result.reversals.map((r) => r.studentId)
    ),
    hydrateUserLabels(
      workerEnv,
      result.reversals.map((r) => r.reversedByUserId)
    ),
  ]);

  return {
    total: result.total,
    reversals: result.reversals.map((r) => {
      const student = studentMap.get(r.studentId);
      return {
        ...r,
        studentName: student?.fullName ?? null,
        admissionNumber: student?.admissionNumber ?? null,
        reversedByLabel: userLabelMap.get(r.reversedByUserId) ?? null,
      };
    }),
  };
}

export async function getReversalByIdService(dbFinance, id) {
  const item = await findReversalById(dbFinance, id);
  if (!item) throw new FinanceServiceError('NOT_FOUND', 'Payment reversal not found.', 404);
  return item;
}

function assertReversalIdempotencyMatches(existing, input) {
  const paymentMatches = existing.paymentId === input.paymentId;
  const amountMatches =
    input.reversedAmountPaise === undefined ||
    existing.reversedAmountPaise === input.reversedAmountPaise;
  const reasonMatches = existing.reason === input.reason;
  if (!paymentMatches || !amountMatches || !reasonMatches) {
    throw new FinanceServiceError(
      'CONFLICT',
      'Idempotency key has already been used for a different payment reversal.',
      409
    );
  }
}

export async function reversePaymentService(dbFinance, actorSession, input, meta = {}) {
  if (input.idempotencyKey) {
    const existingByKey = await findReversalByIdempotencyKey(dbFinance, input.idempotencyKey);
    if (existingByKey) {
      assertReversalIdempotencyMatches(existingByKey, input);
      return markIdempotentReplay(existingByKey);
    }
  }

  const payment = await getPaymentByIdService(dbFinance, input.paymentId);
  if (payment.status === 'REVERSED' || payment.reversal) {
    throw new FinanceServiceError('CONFLICT', 'Payment has already been reversed.', 409);
  }
  if (
    input.reversedAmountPaise !== undefined &&
    input.reversedAmountPaise !== payment.amountPaidPaise
  ) {
    throw new FinanceServiceError(
      'VALIDATION_ERROR',
      'Only full payment reversals are supported in MVP (reversedAmountPaise must equal amountPaidPaise).',
      400
    );
  }

  const timestamp = nowIso();
  const reversalId = crypto.randomUUID();
  const auditStatement = createAuditOutboxStatement(dbFinance, {
    actorUserId: actorSession.userId,
    action: 'REVERSAL',
    entityType: 'PAYMENT',
    entityId: payment.id,
    oldValues: { status: 'POSTED', amountPaidPaise: payment.amountPaidPaise },
    newValues: {
      status: 'REVERSED',
      reversalId,
      reversedAmountPaise: payment.amountPaidPaise,
      reason: input.reason,
    },
    ipAddress: extractAuditIp(meta),
    requestId: meta?.requestId ?? null,
    createdAt: timestamp,
  });

  try {
    await reversePaymentBatch(dbFinance, {
      reversal: {
        id: reversalId,
        paymentId: payment.id,
        reversedAmountPaise: payment.amountPaidPaise,
        reason: input.reason,
        idempotencyKey: input.idempotencyKey ?? null,
        reversedByUserId: actorSession.userId,
        requestId: meta?.requestId ?? null,
        createdAt: timestamp,
      },
      auditStatement,
    });
  } catch (err) {
    if (isUniqueConstraintError(err) && input.idempotencyKey) {
      const existingByKey = await findReversalByIdempotencyKey(dbFinance, input.idempotencyKey);
      if (existingByKey) {
        assertReversalIdempotencyMatches(existingByKey, input);
        return markIdempotentReplay(existingByKey);
      }
    }
    if (isUniqueConstraintError(err)) {
      throw new FinanceServiceError('CONFLICT', 'Payment has already been reversed.', 409);
    }
    throw err;
  }

  return await findReversalById(dbFinance, reversalId);
}

// Receipts & Balances
export async function listReceiptsService(dbFinance, query, workerEnv) {
  const result = await listReceiptsPaginated(dbFinance, {
    paymentId: query.paymentId,
    status: query.status,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  if (result.receipts.length === 0) return result;
  const studentMap = await hydrateStudentProfiles(
    workerEnv,
    result.receipts.map((r) => r.studentId)
  );
  return {
    total: result.total,
    receipts: attachStudentFields(result.receipts, studentMap),
  };
}

export async function getReceiptByIdService(dbFinance, id) {
  const rec = await findReceiptById(dbFinance, id);
  if (!rec) throw new FinanceServiceError('NOT_FOUND', 'Receipt not found.', 404);
  return rec;
}

/**
 * Issue a receipt for a `POSTED` payment that was recorded with `issueReceipt: false`.
 * Returns the existing receipt marked with `markIdempotentReplay(...)` if one already exists.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbFinance
 * @param {Record<string, unknown> | undefined} workerEnv
 * @param {{ userId: string }} actorSession
 * @param {string} paymentId
 * @param {{ ipAddress?: string | null, clientIp?: string | null, requestId?: string | null }} [meta]
 */
export async function issueReceiptForPaymentService(
  dbFinance,
  workerEnv,
  actorSession,
  paymentId,
  meta = {}
) {
  void workerEnv;
  const payment = await findPaymentById(dbFinance, paymentId);
  if (!payment) {
    throw new FinanceServiceError('NOT_FOUND', 'Payment not found.', 404);
  }
  if (payment.status !== 'POSTED') {
    throw new FinanceServiceError('CONFLICT', 'Cannot issue a receipt for a reversed payment.', 409);
  }
  if (payment.receipt) {
    const existing = await findReceiptById(dbFinance, payment.receipt.id);
    if (existing) {
      return markIdempotentReplay(existing);
    }
  }

  const timestamp = nowIso();
  for (let attempt = 0; attempt < 3; attempt++) {
    const receiptId = crypto.randomUUID();
    const receiptNumber = generateDocumentNumber('REC', payment.paymentDate);
    const auditStatement = createAuditOutboxStatement(dbFinance, {
      actorUserId: actorSession.userId,
      action: 'CREATE',
      entityType: 'RECEIPT',
      entityId: receiptId,
      onlyIfChanged: true,
      newValues: {
        paymentId,
        studentId: payment.studentId,
        receiptNumber,
        issuedDate: payment.paymentDate,
      },
      ipAddress: extractAuditIp(meta),
      requestId: meta?.requestId ?? null,
      createdAt: timestamp,
    });

    try {
      const [insertRes] = await createReceiptBatch(dbFinance, {
        receipt: {
          id: receiptId,
          receiptNumber,
          issuedDate: payment.paymentDate,
          createdAt: timestamp,
        },
        paymentId,
        auditStatement,
      });

      if (Number(insertRes?.meta?.changes ?? 0) === 0) {
        const refreshed = await findPaymentById(dbFinance, paymentId);
        if (refreshed?.status !== 'POSTED') {
          throw new FinanceServiceError(
            'CONFLICT',
            'Cannot issue a receipt for a reversed payment.',
            409
          );
        }
        if (refreshed?.receipt) {
          const existing = await findReceiptById(dbFinance, refreshed.receipt.id);
          if (existing) return markIdempotentReplay(existing);
        }
        throw new FinanceServiceError('CONFLICT', 'Unable to issue receipt for payment.', 409);
      }

      return await findReceiptById(dbFinance, receiptId);
    } catch (err) {
      if (isUniqueConstraintError(err, 'receipts.receipt_number') && attempt < 2) {
        continue;
      }
      if (isUniqueConstraintError(err, 'receipts.payment_id')) {
        const refreshed = await findPaymentById(dbFinance, paymentId);
        if (refreshed?.receipt) {
          const existing = await findReceiptById(dbFinance, refreshed.receipt.id);
          if (existing) return markIdempotentReplay(existing);
        }
      }
      if (isUniqueConstraintError(err)) {
        throw new FinanceServiceError(
          'CONFLICT',
          'Unable to allocate a unique receipt number for payment.',
          409
        );
      }
      throw err;
    }
  }

  throw new FinanceServiceError(
    'CONFLICT',
    'Unable to allocate a unique receipt number for payment.',
    409
  );
}

export async function getStudentBalanceService(dbFinance, workerEnv, studentId) {
  await validateStudentExists(workerEnv, studentId);
  return await getStudentBalanceAggregate(dbFinance, studentId);
}

/**
 * Fetch a unified student fee ledger (`balance`, `invoices`, `payments`, `adjustments`).
 * When `academicSessionId` is provided, `invoices` and `adjustments` are scoped to the
 * student's enrollments in that session; `balance` and `payments` remain student-wide
 * because `payments` has no `academic_session_id` column.
 * Caller routes must enforce Admin or verified Parent RBAC (`403` for Student/Teacher).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbFinance
 * @param {Record<string, unknown> | undefined} workerEnv
 * @param {string} studentId
 * @param {{ academicSessionId?: string }} [options]
 */
export async function getStudentFeeLedgerService(
  dbFinance,
  workerEnv,
  studentId,
  { academicSessionId } = {}
) {
  await validateStudentExists(workerEnv, studentId);

  let enrollmentIds;
  if (academicSessionId) {
    const dbStudents = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
    const enrRes = await dbStudents
      .prepare('SELECT id FROM enrollments WHERE student_id = ? AND academic_session_id = ?')
      .bind(studentId, academicSessionId)
      .all();
    enrollmentIds = (enrRes.results || []).map((r) => r.id);
  }

  const [balance, invoicesRes, paymentsRes, adjustmentsRes, studentMap] = await Promise.all([
    getStudentBalanceAggregate(dbFinance, studentId),
    listInvoicesPaginated(dbFinance, {
      studentId,
      enrollmentIds,
      limit: 200,
      offset: 0,
    }),
    listPaymentsPaginated(dbFinance, {
      studentId,
      limit: 200,
      offset: 0,
    }),
    listAdjustmentsPaginated(dbFinance, {
      studentId,
      enrollmentIds,
      limit: 200,
      offset: 0,
    }),
    hydrateStudentProfiles(workerEnv, [studentId]),
  ]);

  const enrollmentMeta = await hydrateEnrollmentMetadata(
    workerEnv,
    invoicesRes.invoices.map((i) => i.enrollmentId)
  );
  const student = studentMap.get(studentId);

  return {
    balance,
    invoices: invoicesRes.invoices.map((inv) => {
      const enr = enrollmentMeta.get(inv.enrollmentId);
      return {
        ...inv,
        studentName: student?.fullName ?? null,
        admissionNumber: student?.admissionNumber ?? null,
        classId: enr?.classId ?? null,
        className: enr?.className ?? null,
      };
    }),
    payments: attachStudentFields(paymentsRes.payments, studentMap),
    adjustments: attachStudentFields(adjustmentsRes.adjustments, studentMap),
  };
}

// ============================================================================
// TEACHER PAYMENTS
// ============================================================================

async function hydrateTeacherProfiles(workerEnv, teacherProfileIds) {
  const map = new Map();
  const uniqueIds = [...new Set((teacherProfileIds || []).filter(Boolean))];
  if (uniqueIds.length === 0) return map;

  const dbAcademics = await resolveOptionalDb(workerEnv, D1_BINDINGS.ACADEMICS);
  if (!dbAcademics) return map;

  const rows = await chunkedInQuery(dbAcademics, {
    ids: uniqueIds,
    chunkSize: MAX_IN_BIND_PARAMS,
    buildStatement: (chunk, placeholders) =>
      dbAcademics
        .prepare(
          `SELECT id, full_name, employee_code, employment_status
           FROM teacher_profiles
           WHERE id IN (${placeholders})`
        )
        .bind(...chunk),
  });
  for (const row of rows) {
    map.set(row.id, {
      id: row.id,
      fullName: row.full_name,
      employeeCode: row.employee_code,
      employmentStatus: row.employment_status,
    });
  }
  return map;
}

export async function getTeacherPaymentByIdService(dbFinance, workerEnv, teacherPaymentId) {
  const payment = await findTeacherPaymentById(dbFinance, teacherPaymentId);
  if (!payment) {
    throw new FinanceServiceError('NOT_FOUND', 'Teacher payment not found.', 404);
  }
  const teacherMap = await hydrateTeacherProfiles(workerEnv, [payment.teacherProfileId]);
  const teacher = teacherMap.get(payment.teacherProfileId) ?? null;
  return {
    ...payment,
    teacherName: teacher?.fullName ?? null,
    teacherEmployeeCode: teacher?.employeeCode ?? null,
  };
}

function assertTeacherPaymentIdempotencyMatches(existing, input) {
  const matches =
    existing.teacherProfileId === input.teacherProfileId &&
    existing.billingMonth === input.billingMonth &&
    existing.billingYear === input.billingYear &&
    existing.amountPaise === input.amountPaise &&
    existing.paymentDate === input.paymentDate &&
    existing.paymentMethod === input.paymentMethod;

  if (!matches) {
    throw new FinanceServiceError(
      'CONFLICT',
      'Idempotency key has already been used for a different teacher payment.',
      409
    );
  }
}

export async function listTeacherPaymentsService(dbFinance, workerEnv, query) {
  const { total, totalPostedPaise, payments } = await listTeacherPaymentsPaginated(dbFinance, {
    teacherProfileId: query.teacherProfileId,
    billingMonth: query.billingMonth,
    billingYear: query.billingYear,
    status: query.status,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });

  const teacherMap = await hydrateTeacherProfiles(
    workerEnv,
    payments.map((p) => p.teacherProfileId)
  );

  return {
    total,
    totalPostedPaise,
    payments: payments.map((p) => {
      const teacher = teacherMap.get(p.teacherProfileId) ?? null;
      return {
        ...p,
        teacherName: teacher?.fullName ?? null,
        teacherEmployeeCode: teacher?.employeeCode ?? null,
      };
    }),
  };
}

export async function createTeacherPaymentService(dbFinance, workerEnv, actorSession, input, meta = {}) {
  assertIntegerPaise(input.amountPaise, { allowNegative: false, allowZero: false, label: 'amountPaise' });

  if (input.idempotencyKey) {
    const existingByKey = await findTeacherPaymentByIdempotencyKey(dbFinance, input.idempotencyKey);
    if (existingByKey) {
      assertTeacherPaymentIdempotencyMatches(existingByKey, input);
      const teacherMap = await hydrateTeacherProfiles(workerEnv, [existingByKey.teacherProfileId]);
      const teacherInfo = teacherMap.get(existingByKey.teacherProfileId) ?? null;
      return markIdempotentReplay({
        ...existingByKey,
        teacherName: teacherInfo?.fullName ?? null,
        teacherEmployeeCode: teacherInfo?.employeeCode ?? null,
      });
    }
  }

  const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);
  const teacher = await dbAcademics
    .prepare('SELECT id, full_name, employee_code FROM teacher_profiles WHERE id = ? LIMIT 1')
    .bind(input.teacherProfileId)
    .first();

  if (!teacher) {
    throw new FinanceServiceError('NOT_FOUND', 'Referenced teacher profile not found.', 404);
  }

  if (input.academicSessionId) {
    const session = await dbAcademics
      .prepare('SELECT id FROM academic_sessions WHERE id = ? LIMIT 1')
      .bind(input.academicSessionId)
      .first();
    if (!session) {
      throw new FinanceServiceError('NOT_FOUND', 'Referenced academic session not found.', 404);
    }
  }

  const maxAttempts = 5;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const id = crypto.randomUUID();
    const voucherNumber =
      attempt < maxAttempts - 1
        ? await getNextTeacherVoucherNumber(dbFinance, input.billingYear, input.billingMonth)
        : generateDocumentNumber(
            'TCH',
            `${input.billingYear}-${String(input.billingMonth).padStart(2, '0')}-01`
          );
    const createdAt = nowIso();

    try {
      await createTeacherPaymentBatch(
        dbFinance,
        {
          id,
          voucherNumber,
          teacherProfileId: input.teacherProfileId,
          academicSessionId: input.academicSessionId ?? null,
          billingMonth: input.billingMonth,
          billingYear: input.billingYear,
          amountPaise: input.amountPaise,
          paymentDate: input.paymentDate,
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber ?? null,
          notes: input.notes ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          recordedByUserId: actorSession.userId,
          createdAt,
        },
        createAuditOutboxStatement(dbFinance, {
          actorUserId: actorSession.userId,
          action: 'CREATE',
          entityType: 'TEACHER_PAYMENT',
          entityId: id,
          newValues: { teacherProfileId: input.teacherProfileId, amountPaise: input.amountPaise, voucherNumber },
          ipAddress: extractAuditIp(meta),
          requestId: meta.requestId,
          createdAt,
        })
      );

      const created = await findTeacherPaymentById(dbFinance, id);
      return {
        ...created,
        teacherName: teacher.full_name,
        teacherEmployeeCode: teacher.employee_code,
      };
    } catch (err) {
      if (isUniqueConstraintError(err, 'idempotency_key') && input.idempotencyKey) {
        const existingByKey = await findTeacherPaymentByIdempotencyKey(dbFinance, input.idempotencyKey);
        if (existingByKey) {
          assertTeacherPaymentIdempotencyMatches(existingByKey, input);
          return markIdempotentReplay({
            ...existingByKey,
            teacherName: teacher.full_name,
            teacherEmployeeCode: teacher.employee_code,
          });
        }
      }
      if (isUniqueConstraintError(err, 'voucher_number') && attempt < maxAttempts - 1) {
        continue;
      }
      if (isUniqueConstraintError(err)) {
        throw new FinanceServiceError('CONFLICT', 'Teacher payment voucher conflict. Please retry.', 409);
      }
      throw err;
    }
  }

  throw new FinanceServiceError('CONFLICT', 'Unable to allocate unique teacher payment voucher.', 409);
}

export async function reverseTeacherPaymentService(dbFinance, workerEnv, actorSession, id, input, meta = {}) {
  const existing = await findTeacherPaymentById(dbFinance, id);
  if (!existing) {
    throw new FinanceServiceError('NOT_FOUND', 'Teacher payment not found.', 404);
  }
  if (existing.status === 'REVERSED') {
    throw new FinanceServiceError('CONFLICT', 'Teacher payment has already been reversed.', 409);
  }

  const reversedAt = nowIso();
  const [reversal] = await reverseTeacherPaymentBatch(dbFinance, {
    id,
    reversedByUserId: actorSession.userId,
    reversedAt,
    reversalReason: input.reason,
    auditStatement: createAuditOutboxStatement(dbFinance, {
      actorUserId: actorSession.userId,
      action: 'REVERSAL',
      entityType: 'TEACHER_PAYMENT',
      entityId: id,
      oldValues: {
        status: existing.status,
        voucherNumber: existing.voucherNumber,
        amountPaise: existing.amountPaise,
        teacherProfileId: existing.teacherProfileId,
      },
      newValues: {
        status: 'REVERSED',
        reason: input.reason,
        voucherNumber: existing.voucherNumber,
        amountPaise: existing.amountPaise,
        teacherProfileId: existing.teacherProfileId,
      },
      ipAddress: extractAuditIp(meta),
      requestId: meta.requestId,
      createdAt: reversedAt,
      onlyIfChanged: true,
    }),
  });
  if (reversal.meta.changes !== 1) {
    throw new FinanceServiceError('CONFLICT', 'Teacher payment has already been reversed.', 409);
  }

  const updated = await findTeacherPaymentById(dbFinance, id);
  const teacherMap = await hydrateTeacherProfiles(workerEnv, [updated.teacherProfileId]);
  const teacher = teacherMap.get(updated.teacherProfileId) ?? null;
  return {
    ...updated,
    teacherName: teacher?.fullName ?? null,
    teacherEmployeeCode: teacher?.employeeCode ?? null,
  };
}
