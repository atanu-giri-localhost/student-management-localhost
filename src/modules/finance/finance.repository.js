/**
 * Direct Cloudflare D1 (`DB_FINANCE`) repository for the finance ledger.
 * Uses strictly integer paise and parameterized prepared statements.
 */

import { todayIsoDate } from '@/lib/dates/format';

const MAX_IN_PARAMS = 80;

function buildPlaceholders(count) {
  return Array.from({ length: count }, () => '?').join(', ');
}

function chunkIds(items, size = MAX_IN_PARAMS) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function listFeeComponentsPaginated(dbFinance, { limit, offset }) {
  const [countRes, rowsRes] = await dbFinance.batch([
    dbFinance.prepare('SELECT COUNT(*) AS total FROM fee_components'),
    dbFinance
      .prepare('SELECT id, code, name, description FROM fee_components ORDER BY code ASC LIMIT ? OFFSET ?')
      .bind(limit, offset),
  ]);
  return {
    total: Number(countRes.results[0]?.total ?? 0),
    components: (rowsRes.results || []).map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description ?? null,
    })),
  };
}

export async function findFeeComponentById(dbFinance, id) {
  const r = await dbFinance
    .prepare('SELECT id, code, name, description FROM fee_components WHERE id = ? LIMIT 1')
    .bind(id)
    .first();
  return r ? { id: r.id, code: r.code, name: r.name, description: r.description ?? null } : null;
}

/**
 * Batch-fetch fee components by IDs (`IN (...)` chunked <= 80).
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbFinance
 * @param {string[]} componentIds
 */
export async function findFeeComponentsByIds(dbFinance, componentIds) {
  const uniqueIds = [...new Set((componentIds || []).filter(Boolean))];
  const map = new Map();
  if (uniqueIds.length === 0) return map;

  const statements = chunkIds(uniqueIds, MAX_IN_PARAMS).map((chunk) =>
    dbFinance
      .prepare(
        `SELECT id, code, name, description
         FROM fee_components
         WHERE id IN (${buildPlaceholders(chunk.length)})`
      )
      .bind(...chunk)
  );
  const batchResults = await dbFinance.batch(statements);
  for (const res of batchResults) {
    for (const r of res.results || []) {
      map.set(r.id, {
        id: r.id,
        code: r.code,
        name: r.name,
        description: r.description ?? null,
      });
    }
  }
  return map;
}

export async function createFeeComponentBatch(dbFinance, { component, auditStatement }) {
  return await dbFinance.batch([
    dbFinance
      .prepare('INSERT INTO fee_components (id, code, name, description) VALUES (?, ?, ?, ?)')
      .bind(component.id, component.code, component.name, component.description ?? null),
    auditStatement,
  ]);
}

export async function updateFeeComponentBatch(dbFinance, { id, fields, auditStatement }) {
  const sets = [];
  const params = [];
  if (fields.name !== undefined) {
    sets.push('name = ?');
    params.push(fields.name);
  }
  if (fields.description !== undefined) {
    sets.push('description = ?');
    params.push(fields.description ?? null);
  }
  params.push(id);
  return await dbFinance.batch([
    dbFinance.prepare(`UPDATE fee_components SET ${sets.join(', ')} WHERE id = ?`).bind(...params),
    auditStatement,
  ]);
}

export async function listFeeStructuresPaginated(dbFinance, { academicSessionId, classId, limit, offset }) {
  const where = [];
  const params = [];
  if (academicSessionId) {
    where.push('fs.academic_session_id = ?');
    params.push(academicSessionId);
  }
  if (classId) {
    where.push('fs.class_id = ?');
    params.push(classId);
  }
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [countRes, rowsRes] = await dbFinance.batch([
    dbFinance.prepare(`SELECT COUNT(*) AS total FROM fee_structures fs ${clause}`).bind(...params),
    dbFinance
      .prepare(
        `SELECT fs.id, fs.academic_session_id, fs.class_id, fs.fee_component_id,
                fs.default_amount_paise, fs.effective_from, fc.code AS component_code, fc.name AS component_name
         FROM fee_structures fs
         INNER JOIN fee_components fc ON fc.id = fs.fee_component_id
         ${clause}
         ORDER BY fs.effective_from DESC, fc.code ASC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset),
  ]);
  return {
    total: Number(countRes.results[0]?.total ?? 0),
    structures: (rowsRes.results || []).map((r) => ({
      id: r.id,
      academicSessionId: r.academic_session_id,
      classId: r.class_id,
      feeComponentId: r.fee_component_id,
      componentCode: r.component_code,
      componentName: r.component_name,
      defaultAmountPaise: Number(r.default_amount_paise),
      effectiveFrom: r.effective_from,
    })),
  };
}

export async function findFeeStructureById(dbFinance, id) {
  const r = await dbFinance
    .prepare(
      `SELECT fs.id, fs.academic_session_id, fs.class_id, fs.fee_component_id,
              fs.default_amount_paise, fs.effective_from, fc.code AS component_code, fc.name AS component_name
       FROM fee_structures fs
       INNER JOIN fee_components fc ON fc.id = fs.fee_component_id
       WHERE fs.id = ? LIMIT 1`
    )
    .bind(id)
    .first();
  if (!r) return null;
  return {
    id: r.id,
    academicSessionId: r.academic_session_id,
    classId: r.class_id,
    feeComponentId: r.fee_component_id,
    componentCode: r.component_code,
    componentName: r.component_name,
    defaultAmountPaise: Number(r.default_amount_paise),
    effectiveFrom: r.effective_from,
  };
}

export async function createFeeStructureBatch(dbFinance, { structure, auditStatement }) {
  return await dbFinance.batch([
    dbFinance
      .prepare(
        `INSERT INTO fee_structures (id, academic_session_id, class_id, fee_component_id, default_amount_paise, effective_from)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        structure.id,
        structure.academicSessionId,
        structure.classId,
        structure.feeComponentId,
        structure.defaultAmountPaise,
        structure.effectiveFrom
      ),
    auditStatement,
  ]);
}

export async function updateFeeStructureBatch(dbFinance, { id, fields, auditStatement }) {
  const sets = [];
  const params = [];
  if (fields.defaultAmountPaise !== undefined) {
    sets.push('default_amount_paise = ?');
    params.push(fields.defaultAmountPaise);
  }
  if (fields.effectiveFrom !== undefined) {
    sets.push('effective_from = ?');
    params.push(fields.effectiveFrom);
  }
  params.push(id);
  return await dbFinance.batch([
    dbFinance.prepare(`UPDATE fee_structures SET ${sets.join(', ')} WHERE id = ?`).bind(...params),
    auditStatement,
  ]);
}

export async function listStudentFeeAssignmentsPaginated(dbFinance, { enrollmentId, limit, offset }) {
  const where = enrollmentId ? 'WHERE sfa.enrollment_id = ?' : '';
  const params = enrollmentId ? [enrollmentId] : [];
  const [countRes, rowsRes] = await dbFinance.batch([
    dbFinance.prepare(`SELECT COUNT(*) AS total FROM student_fee_assignments sfa ${where}`).bind(...params),
    dbFinance
      .prepare(
        `SELECT sfa.id, sfa.enrollment_id, sfa.fee_component_id, sfa.custom_amount_paise,
                sfa.reason, sfa.effective_from, fc.code AS component_code, fc.name AS component_name
         FROM student_fee_assignments sfa
         INNER JOIN fee_components fc ON fc.id = sfa.fee_component_id
         ${where}
         ORDER BY sfa.effective_from DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset),
  ]);
  return {
    total: Number(countRes.results[0]?.total ?? 0),
    assignments: (rowsRes.results || []).map((r) => ({
      id: r.id,
      enrollmentId: r.enrollment_id,
      feeComponentId: r.fee_component_id,
      componentCode: r.component_code,
      componentName: r.component_name,
      customAmountPaise: Number(r.custom_amount_paise),
      reason: r.reason ?? null,
      effectiveFrom: r.effective_from,
    })),
  };
}

export async function findStudentFeeAssignmentById(dbFinance, id, dbStudents = null) {
  const r = await dbFinance
    .prepare(
      `SELECT sfa.id, sfa.enrollment_id, sfa.fee_component_id, sfa.custom_amount_paise,
              sfa.reason, sfa.effective_from, fc.code AS component_code, fc.name AS component_name
       FROM student_fee_assignments sfa
       INNER JOIN fee_components fc ON fc.id = sfa.fee_component_id
       WHERE sfa.id = ? LIMIT 1`
    )
    .bind(id)
    .first();
  if (!r) return null;

  let studentId = null;
  if (dbStudents) {
    const enr = await dbStudents
      .prepare('SELECT student_id FROM enrollments WHERE id = ? LIMIT 1')
      .bind(r.enrollment_id)
      .first();
    studentId = enr?.student_id ?? null;
  }
  if (!studentId) {
    const invRow = await dbFinance
      .prepare('SELECT student_id FROM invoices WHERE enrollment_id = ? LIMIT 1')
      .bind(r.enrollment_id)
      .first();
    studentId = invRow?.student_id ?? null;
  }

  return {
    id: r.id,
    studentId,
    enrollmentId: r.enrollment_id,
    feeComponentId: r.fee_component_id,
    componentCode: r.component_code,
    componentName: r.component_name,
    customAmountPaise: Number(r.custom_amount_paise),
    reason: r.reason ?? null,
    effectiveFrom: r.effective_from,
  };
}

export async function createStudentFeeAssignmentBatch(dbFinance, { assignment, auditStatement }) {
  return await dbFinance.batch([
    dbFinance
      .prepare(
        `INSERT INTO student_fee_assignments (id, enrollment_id, fee_component_id, custom_amount_paise, reason, effective_from)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        assignment.id,
        assignment.enrollmentId,
        assignment.feeComponentId,
        assignment.customAmountPaise,
        assignment.reason ?? null,
        assignment.effectiveFrom
      ),
    auditStatement,
  ]);
}

export async function updateStudentFeeAssignmentBatch(dbFinance, { id, fields, auditStatement }) {
  const sets = [];
  const params = [];
  if (fields.customAmountPaise !== undefined) {
    sets.push('custom_amount_paise = ?');
    params.push(fields.customAmountPaise);
  }
  if (fields.reason !== undefined) {
    sets.push('reason = ?');
    params.push(fields.reason ?? null);
  }
  if (fields.effectiveFrom !== undefined) {
    sets.push('effective_from = ?');
    params.push(fields.effectiveFrom);
  }
  params.push(id);
  return await dbFinance.batch([
    dbFinance.prepare(`UPDATE student_fee_assignments SET ${sets.join(', ')} WHERE id = ?`).bind(...params),
    auditStatement,
  ]);
}

export async function findResolvedFeeItemsForEnrollment(dbFinance, { academicSessionId, classId, enrollmentId, invoiceType }) {
  const { results } = await dbFinance
    .prepare(
      `SELECT fs.fee_component_id, fc.code AS component_code, fc.name AS component_name,
              COALESCE(sfa.custom_amount_paise, fs.default_amount_paise) AS amount_paise
       FROM fee_structures fs
       INNER JOIN fee_components fc ON fc.id = fs.fee_component_id
       LEFT JOIN student_fee_assignments sfa
         ON sfa.enrollment_id = ? AND sfa.fee_component_id = fs.fee_component_id
       WHERE fs.academic_session_id = ?
         AND fs.class_id = ?
       ORDER BY fc.code ASC`
    )
    .bind(enrollmentId, academicSessionId, classId)
    .all();

  return (results || []).filter((r) => {
    if (invoiceType === 'SEPARATE_COACHING') return r.component_code === 'COACHING';
    if (invoiceType === 'SEPARATE_MESS') return r.component_code === 'MESS';
    return true;
  });
}

export async function getInvoiceLedgerTotals(dbFinance, invoiceId) {
  const [paidRow, adjRow] = await dbFinance.batch([
    dbFinance
      .prepare(
        `SELECT COALESCE(SUM(pa.allocated_amount_paise), 0) AS paid_paise
         FROM payment_allocations pa
         INNER JOIN payments p ON p.id = pa.payment_id
         WHERE pa.invoice_id = ?
           AND p.status = 'POSTED'`
      )
      .bind(invoiceId),
    dbFinance
      .prepare(
        `SELECT COALESCE(SUM(amount_paise), 0) AS adjustment_paise
         FROM fee_adjustments
         WHERE invoice_id = ?
           AND status = 'POSTED'`
      )
      .bind(invoiceId),
  ]);
  return {
    paidPaise: Number(paidRow.results?.[0]?.paid_paise ?? 0),
    adjustmentPaise: Number(adjRow.results?.[0]?.adjustment_paise ?? 0),
  };
}

export async function findInvoiceById(dbFinance, invoiceId) {
  const [invRes, itemsRes, paidRes, adjRes] = await dbFinance.batch([
    dbFinance
      .prepare(
        `SELECT id, invoice_number, student_id, enrollment_id, billing_month, billing_year,
                invoice_type, total_amount_paise, due_date, status, created_at
         FROM invoices WHERE id = ? LIMIT 1`
      )
      .bind(invoiceId),
    dbFinance
      .prepare(
        `SELECT ii.id, ii.invoice_id, ii.fee_component_id, ii.description, ii.amount_paise,
                fc.code AS component_code, fc.name AS component_name
         FROM invoice_items ii
         INNER JOIN fee_components fc ON fc.id = ii.fee_component_id
         WHERE ii.invoice_id = ?`
      )
      .bind(invoiceId),
    dbFinance
      .prepare(
        `SELECT COALESCE(SUM(pa.allocated_amount_paise), 0) AS paid_paise
         FROM payment_allocations pa
         INNER JOIN payments p ON p.id = pa.payment_id
         WHERE pa.invoice_id = ?
           AND p.status = 'POSTED'`
      )
      .bind(invoiceId),
    dbFinance
      .prepare(
        `SELECT COALESCE(SUM(amount_paise), 0) AS adjustment_paise
         FROM fee_adjustments
         WHERE invoice_id = ?
           AND status = 'POSTED'`
      )
      .bind(invoiceId),
  ]);
  const r = invRes.results?.[0];
  if (!r) return null;

  const paidPaise = Number(paidRes.results?.[0]?.paid_paise ?? 0);
  const adjustmentPaise = Number(adjRes.results?.[0]?.adjustment_paise ?? 0);
  const totalAmountPaise = Number(r.total_amount_paise);
  const netPayablePaise = Math.max(0, totalAmountPaise + adjustmentPaise);
  const outstandingPaise = Math.max(0, netPayablePaise - paidPaise);

  return {
    id: r.id,
    invoiceNumber: r.invoice_number,
    studentId: r.student_id,
    enrollmentId: r.enrollment_id,
    billingMonth: Number(r.billing_month),
    billingYear: Number(r.billing_year),
    invoiceType: r.invoice_type,
    totalAmountPaise,
    adjustmentPaise,
    netPayablePaise,
    paidPaise,
    outstandingPaise,
    dueDate: r.due_date,
    status: r.status,
    createdAt: r.created_at,
    items: (itemsRes.results || []).map((it) => ({
      id: it.id,
      feeComponentId: it.fee_component_id,
      componentCode: it.component_code,
      componentName: it.component_name,
      description: it.description,
      amountPaise: Number(it.amount_paise),
    })),
  };
}

/**
 * Batch-fetch invoice headers and computed ledger balances for a list of invoice IDs.
 * Eliminates N+1 roundtrips during multi-invoice payment allocations.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbFinance
 * @param {string[]} invoiceIds
 */
export async function findInvoicesByIds(dbFinance, invoiceIds) {
  const uniqueIds = [...new Set((invoiceIds || []).filter(Boolean))];
  const map = new Map();
  if (uniqueIds.length === 0) return map;

  const statements = chunkIds(uniqueIds, MAX_IN_PARAMS).map((chunk) =>
    dbFinance
      .prepare(
        `SELECT
           i.id, i.invoice_number, i.student_id, i.enrollment_id, i.billing_month,
           i.billing_year, i.invoice_type, i.total_amount_paise, i.due_date, i.status, i.created_at,
           COALESCE((
             SELECT SUM(pa.allocated_amount_paise)
             FROM payment_allocations pa
             INNER JOIN payments p ON p.id = pa.payment_id
             WHERE pa.invoice_id = i.id AND p.status = 'POSTED'
           ), 0) AS paid_paise,
           COALESCE((
             SELECT SUM(fa.amount_paise)
             FROM fee_adjustments fa
             WHERE fa.invoice_id = i.id AND fa.status = 'POSTED'
           ), 0) AS adjustment_paise
         FROM invoices i
         WHERE i.id IN (${buildPlaceholders(chunk.length)})`
      )
      .bind(...chunk)
  );
  const batchResults = await dbFinance.batch(statements);
  for (const res of batchResults) {
    for (const r of res.results || []) {
      const totalAmountPaise = Number(r.total_amount_paise);
      const paidPaise = Number(r.paid_paise ?? 0);
      const adjustmentPaise = Number(r.adjustment_paise ?? 0);
      const netPayablePaise = Math.max(0, totalAmountPaise + adjustmentPaise);
      const outstandingPaise = Math.max(0, netPayablePaise - paidPaise);
      map.set(r.id, {
        id: r.id,
        invoiceNumber: r.invoice_number,
        studentId: r.student_id,
        enrollmentId: r.enrollment_id,
        billingMonth: Number(r.billing_month),
        billingYear: Number(r.billing_year),
        invoiceType: r.invoice_type,
        totalAmountPaise,
        adjustmentPaise,
        netPayablePaise,
        paidPaise,
        outstandingPaise,
        dueDate: r.due_date,
        status: r.status,
        createdAt: r.created_at,
      });
    }
  }
  return map;
}

export async function findClassFeeStructuresForBilling(
  dbFinance,
  { academicSessionId, classId, invoiceType }
) {
  const { results } = await dbFinance
    .prepare(
      `SELECT fs.fee_component_id, fc.code AS component_code, fc.name AS component_name,
              fs.default_amount_paise
       FROM fee_structures fs
       INNER JOIN fee_components fc ON fc.id = fs.fee_component_id
       WHERE fs.academic_session_id = ?
         AND fs.class_id = ?
       ORDER BY fc.code ASC`
    )
    .bind(academicSessionId, classId)
    .all();

  return (results || [])
    .filter((r) => {
      if (invoiceType === 'SEPARATE_COACHING') return r.component_code === 'COACHING';
      if (invoiceType === 'SEPARATE_MESS') return r.component_code === 'MESS';
      return true;
    })
    .map((r) => ({
      feeComponentId: r.fee_component_id,
      componentCode: r.component_code,
      componentName: r.component_name,
      defaultAmountPaise: Number(r.default_amount_paise),
    }));
}

export async function findStudentFeeAssignmentsByEnrollmentIds(dbFinance, enrollmentIds) {
  const uniqueIds = [...new Set(enrollmentIds)].filter(Boolean);
  const overrides = new Map();
  if (uniqueIds.length === 0) return overrides;

  for (const chunk of chunkIds(uniqueIds, MAX_IN_PARAMS)) {
    const placeholders = buildPlaceholders(chunk.length);
    const { results } = await dbFinance
      .prepare(
        `SELECT enrollment_id, fee_component_id, custom_amount_paise
         FROM student_fee_assignments
         WHERE enrollment_id IN (${placeholders})`
      )
      .bind(...chunk)
      .all();
    for (const row of results || []) {
      overrides.set(`${row.enrollment_id}:${row.fee_component_id}`, Number(row.custom_amount_paise));
    }
  }
  return overrides;
}

export async function findExistingBilledStudentIds(
  dbFinance,
  { studentIds, billingMonth, billingYear, invoiceType }
) {
  const uniqueIds = [...new Set(studentIds)].filter(Boolean);
  const billed = new Set();
  if (uniqueIds.length === 0) return billed;

  for (const chunk of chunkIds(uniqueIds, MAX_IN_PARAMS)) {
    const placeholders = buildPlaceholders(chunk.length);
    const { results } = await dbFinance
      .prepare(
        `SELECT student_id
         FROM invoices
         WHERE billing_month = ?
           AND billing_year = ?
           AND invoice_type = ?
           AND student_id IN (${placeholders})`
      )
      .bind(billingMonth, billingYear, invoiceType, ...chunk)
      .all();
    for (const row of results || []) {
      billed.add(row.student_id);
    }
  }
  return billed;
}

export function buildCreateBulkInvoiceStatements(dbFinance, { invoice, items, auditStatement }) {
  return [
    dbFinance
      .prepare(
        `INSERT INTO invoices (
          id, invoice_number, student_id, enrollment_id, billing_month, billing_year,
          invoice_type, total_amount_paise, due_date, status, created_at
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE NOT EXISTS (
          SELECT 1 FROM invoices
          WHERE student_id = ?
            AND billing_month = ?
            AND billing_year = ?
            AND invoice_type = ?
        )`
      )
      .bind(
        invoice.id,
        invoice.invoiceNumber,
        invoice.studentId,
        invoice.enrollmentId,
        invoice.billingMonth,
        invoice.billingYear,
        invoice.invoiceType,
        invoice.totalAmountPaise,
        invoice.dueDate,
        invoice.status,
        invoice.createdAt,
        invoice.studentId,
        invoice.billingMonth,
        invoice.billingYear,
        invoice.invoiceType
      ),
    ...items.map((item) =>
      dbFinance
        .prepare(
          `INSERT INTO invoice_items (id, invoice_id, fee_component_id, description, amount_paise)
           SELECT ?, ?, ?, ?, ?
           WHERE EXISTS (SELECT 1 FROM invoices WHERE id = ?)`
        )
        .bind(item.id, invoice.id, item.feeComponentId, item.description, item.amountPaise, invoice.id)
    ),
    auditStatement,
  ];
}

export function buildCreateInvoiceStatements(dbFinance, { invoice, items, auditStatement }) {
  return [
    dbFinance
      .prepare(
        `INSERT INTO invoices (
          id, invoice_number, student_id, enrollment_id, billing_month, billing_year,
          invoice_type, total_amount_paise, due_date, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        invoice.id,
        invoice.invoiceNumber,
        invoice.studentId,
        invoice.enrollmentId,
        invoice.billingMonth,
        invoice.billingYear,
        invoice.invoiceType,
        invoice.totalAmountPaise,
        invoice.dueDate,
        invoice.status,
        invoice.createdAt
      ),
    ...items.map((item) =>
      dbFinance
        .prepare(
          'INSERT INTO invoice_items (id, invoice_id, fee_component_id, description, amount_paise) VALUES (?, ?, ?, ?, ?)'
        )
        .bind(item.id, invoice.id, item.feeComponentId, item.description, item.amountPaise)
    ),
    auditStatement,
  ];
}

function mapInvoiceListRow(r, today) {
  const totalAmountPaise = Number(r.total_amount_paise);
  const paidPaise = Number(r.paid_paise ?? 0);
  const adjustmentsPaise = Number(r.adjustments_paise ?? 0);
  const netPayablePaise = Number(
    r.net_payable_paise ?? Math.max(0, totalAmountPaise + adjustmentsPaise)
  );
  const outstandingPaise = Number(
    r.outstanding_paise ?? Math.max(0, netPayablePaise - paidPaise)
  );
  const isOverdue = outstandingPaise > 0 && r.due_date < today;

  return {
    id: r.id,
    invoiceNumber: r.invoice_number,
    studentId: r.student_id,
    enrollmentId: r.enrollment_id,
    billingMonth: Number(r.billing_month),
    billingYear: Number(r.billing_year),
    invoiceType: r.invoice_type,
    totalAmountPaise,
    paidPaise,
    adjustmentsPaise,
    netPayablePaise,
    outstandingPaise,
    dueDate: r.due_date,
    status: r.status,
    isOverdue,
    createdAt: r.created_at,
  };
}

function buildInvoiceBaseFilters(filters, enrollmentSubset = null) {
  const where = [];
  const params = [];
  if (filters.studentId) {
    where.push('i.student_id = ?');
    params.push(filters.studentId);
  }
  if (filters.enrollmentId) {
    where.push('i.enrollment_id = ?');
    params.push(filters.enrollmentId);
  }
  if (Array.isArray(enrollmentSubset) && enrollmentSubset.length > 0) {
    where.push(`i.enrollment_id IN (${buildPlaceholders(enrollmentSubset.length)})`);
    params.push(...enrollmentSubset);
  }
  if (filters.status) {
    where.push('i.status = ?');
    params.push(filters.status);
  }
  if (filters.billingYear !== undefined) {
    where.push('i.billing_year = ?');
    params.push(filters.billingYear);
  }
  if (filters.billingMonth !== undefined) {
    where.push('i.billing_month = ?');
    params.push(filters.billingMonth);
  }
  return {
    clause: where.length > 0 ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

function buildInvoiceDerivedFilters(filters, today) {
  const where = [];
  const params = [];
  if (filters.onlyOutstanding) {
    where.push('outstanding_paise > 0');
  }
  if (filters.overdue === true) {
    where.push('outstanding_paise > 0 AND due_date < ?');
    params.push(today);
  } else if (filters.overdue === false) {
    where.push('(outstanding_paise = 0 OR due_date >= ?)');
    params.push(today);
  }
  return {
    clause: where.length > 0 ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

const INVOICE_LEDGER_CTE = `
  SELECT
    i.id,
    i.invoice_number,
    i.student_id,
    i.enrollment_id,
    i.billing_month,
    i.billing_year,
    i.invoice_type,
    i.total_amount_paise,
    i.due_date,
    i.status,
    i.created_at,
    COALESCE((
      SELECT SUM(pa.allocated_amount_paise)
      FROM payment_allocations pa
      INNER JOIN payments p ON p.id = pa.payment_id
      WHERE pa.invoice_id = i.id AND p.status = 'POSTED'
    ), 0) AS paid_paise,
    COALESCE((
      SELECT SUM(fa.amount_paise)
      FROM fee_adjustments fa
      WHERE fa.invoice_id = i.id AND fa.status = 'POSTED'
    ), 0) AS adjustments_paise,
    MAX(0, i.total_amount_paise + COALESCE((
      SELECT SUM(fa.amount_paise)
      FROM fee_adjustments fa
      WHERE fa.invoice_id = i.id AND fa.status = 'POSTED'
    ), 0)) AS net_payable_paise,
    MAX(
      0,
      MAX(0, i.total_amount_paise + COALESCE((
        SELECT SUM(fa.amount_paise)
        FROM fee_adjustments fa
        WHERE fa.invoice_id = i.id AND fa.status = 'POSTED'
      ), 0)) - COALESCE((
        SELECT SUM(pa.allocated_amount_paise)
        FROM payment_allocations pa
        INNER JOIN payments p ON p.id = pa.payment_id
        WHERE pa.invoice_id = i.id AND p.status = 'POSTED'
      ), 0)
    ) AS outstanding_paise
  FROM invoices i
`;

const INVOICE_LEDGER_COLUMNS = `
  id, invoice_number, student_id, enrollment_id, billing_month, billing_year,
  invoice_type, total_amount_paise, paid_paise, adjustments_paise,
  net_payable_paise, outstanding_paise, due_date, status, created_at
`;

export async function listInvoicesPaginated(dbFinance, filters) {
  const today = filters.today || todayIsoDate();
  const enrollmentIds = Array.isArray(filters.enrollmentIds) ? filters.enrollmentIds : null;

  if (enrollmentIds && enrollmentIds.length === 0) {
    return { total: 0, totalOutstandingPaise: 0, invoices: [] };
  }

  if (enrollmentIds && enrollmentIds.length > MAX_IN_PARAMS) {
    const derived = buildInvoiceDerivedFilters(filters, today);
    const statements = chunkIds(enrollmentIds, MAX_IN_PARAMS).map((chunk) => {
      const base = buildInvoiceBaseFilters(filters, chunk);
      return dbFinance
        .prepare(
          `WITH invoice_ledger AS (${INVOICE_LEDGER_CTE} ${base.clause})
           SELECT ${INVOICE_LEDGER_COLUMNS}
           FROM invoice_ledger
           ${derived.clause}`
        )
        .bind(...base.params, ...derived.params);
    });
    const chunkResults = await dbFinance.batch(statements);
    const merged = [];
    for (const res of chunkResults) {
      for (const r of res.results || []) {
        merged.push(mapInvoiceListRow(r, today));
      }
    }
    merged.sort(
      (a, b) =>
        b.billingYear - a.billingYear ||
        b.billingMonth - a.billingMonth ||
        String(b.createdAt).localeCompare(String(a.createdAt))
    );
    const totalOutstandingPaise = merged.reduce((sum, inv) => sum + inv.outstandingPaise, 0);
    return {
      total: merged.length,
      totalOutstandingPaise,
      invoices: merged.slice(filters.offset, filters.offset + filters.limit),
    };
  }

  const base = buildInvoiceBaseFilters(filters, enrollmentIds);
  const derived = buildInvoiceDerivedFilters(filters, today);
  const allParams = [...base.params, ...derived.params];

  const [summaryRes, rowsRes] = await dbFinance.batch([
    dbFinance
      .prepare(
        `WITH invoice_ledger AS (${INVOICE_LEDGER_CTE} ${base.clause})
         SELECT COUNT(*) AS total,
                COALESCE(SUM(outstanding_paise), 0) AS total_outstanding_paise
         FROM invoice_ledger
         ${derived.clause}`
      )
      .bind(...allParams),
    dbFinance
      .prepare(
        `WITH invoice_ledger AS (${INVOICE_LEDGER_CTE} ${base.clause})
         SELECT ${INVOICE_LEDGER_COLUMNS}
         FROM invoice_ledger
         ${derived.clause}
         ORDER BY billing_year DESC, billing_month DESC, created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...allParams, filters.limit, filters.offset),
  ]);

  return {
    total: Number(summaryRes.results?.[0]?.total ?? 0),
    totalOutstandingPaise: Number(summaryRes.results?.[0]?.total_outstanding_paise ?? 0),
    invoices: (rowsRes.results || []).map((r) => mapInvoiceListRow(r, today)),
  };
}

export async function createInvoiceBatch(dbFinance, { invoice, items, auditStatement }) {
  const statements = buildCreateInvoiceStatements(dbFinance, { invoice, items, auditStatement });
  return await dbFinance.batch(statements);
}

export async function findPaymentById(dbFinance, paymentId) {
  const [payRes, allocRes, recRes, revRes] = await dbFinance.batch([
    dbFinance
      .prepare(
        `SELECT id, student_id, amount_paid_paise, payment_method, transaction_reference,
                idempotency_key, status, payment_date, notes, recorded_by_user_id, created_at
         FROM payments WHERE id = ? LIMIT 1`
      )
      .bind(paymentId),
    dbFinance
      .prepare(
        `SELECT id, payment_id, invoice_id, allocated_amount_paise, created_at
         FROM payment_allocations WHERE payment_id = ?`
      )
      .bind(paymentId),
    dbFinance
      .prepare(
        `SELECT id, receipt_number, payment_id, status, voided_at, issued_date, created_at
         FROM receipts WHERE payment_id = ? LIMIT 1`
      )
      .bind(paymentId),
    dbFinance
      .prepare(
        `SELECT id, payment_id, reversed_amount_paise, reason, idempotency_key, reversed_by_user_id, request_id, created_at
         FROM payment_reversals WHERE payment_id = ? LIMIT 1`
      )
      .bind(paymentId),
  ]);
  const r = payRes.results?.[0];
  if (!r) return null;

  const allocations = (allocRes.results || []).map((a) => ({
    id: a.id,
    paymentId: a.payment_id,
    invoiceId: a.invoice_id,
    allocatedAmountPaise: Number(a.allocated_amount_paise),
    createdAt: a.created_at,
  }));
  const allocatedTotalPaise = allocations.reduce((s, a) => s + a.allocatedAmountPaise, 0);
  const amountPaidPaise = Number(r.amount_paid_paise);

  const rec = recRes.results?.[0];
  const rev = revRes.results?.[0];

  return {
    id: r.id,
    studentId: r.student_id,
    amountPaidPaise,
    allocatedTotalPaise,
    unallocatedPaise: Math.max(0, amountPaidPaise - allocatedTotalPaise),
    paymentMethod: r.payment_method,
    transactionReference: r.transaction_reference ?? null,
    idempotencyKey: r.idempotency_key ?? null,
    status: r.status,
    paymentDate: r.payment_date,
    notes: r.notes ?? null,
    recordedByUserId: r.recorded_by_user_id ?? null,
    createdAt: r.created_at,
    allocations,
    receipt: rec
      ? {
          id: rec.id,
          receiptNumber: rec.receipt_number,
          status: rec.status,
          voidedAt: rec.voided_at ?? null,
          issuedDate: rec.issued_date,
          createdAt: rec.created_at,
        }
      : null,
    reversal: rev
      ? {
          id: rev.id,
          reversedAmountPaise: Number(rev.reversed_amount_paise),
          reason: rev.reason,
          reversedByUserId: rev.reversed_by_user_id,
          createdAt: rev.created_at,
        }
      : null,
  };
}

export async function findPaymentByIdempotencyKey(dbFinance, idempotencyKey) {
  const row = await dbFinance
    .prepare('SELECT id FROM payments WHERE idempotency_key = ? LIMIT 1')
    .bind(idempotencyKey)
    .first();
  return row ? await findPaymentById(dbFinance, row.id) : null;
}

export async function listPaymentsPaginated(
  dbFinance,
  { studentId, status, paymentMethod, fromDate, toDate, limit, offset }
) {
  const where = [];
  const params = [];
  if (studentId) {
    where.push('student_id = ?');
    params.push(studentId);
  }
  if (status) {
    where.push('status = ?');
    params.push(status);
  }
  if (paymentMethod) {
    where.push('payment_method = ?');
    params.push(paymentMethod);
  }
  if (fromDate) {
    where.push('payment_date >= ?');
    params.push(fromDate);
  }
  if (toDate) {
    where.push('payment_date <= ?');
    params.push(toDate);
  }
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const postedWhere = [];
  const postedParams = [];
  if (studentId) {
    postedWhere.push('student_id = ?');
    postedParams.push(studentId);
  }
  if (paymentMethod) {
    postedWhere.push('payment_method = ?');
    postedParams.push(paymentMethod);
  }
  if (fromDate) {
    postedWhere.push('payment_date >= ?');
    postedParams.push(fromDate);
  }
  if (toDate) {
    postedWhere.push('payment_date <= ?');
    postedParams.push(toDate);
  }
  if (status === 'REVERSED') {
    postedWhere.push('1 = 0');
  } else {
    postedWhere.push("status = 'POSTED'");
  }
  const postedClause = `WHERE ${postedWhere.join(' AND ')}`;

  const [countRes, rowsRes, sumRes] = await dbFinance.batch([
    dbFinance.prepare(`SELECT COUNT(*) AS total FROM payments ${clause}`).bind(...params),
    dbFinance
      .prepare(
        `WITH payment_page AS (
           SELECT id, student_id, amount_paid_paise, payment_method, transaction_reference,
                  status, payment_date, created_at
           FROM payments ${clause}
           ORDER BY payment_date DESC, created_at DESC, id DESC
           LIMIT ? OFFSET ?
         )
         SELECT p.*, r.id AS receipt_id, r.receipt_number, r.status AS receipt_status
         FROM payment_page p
         LEFT JOIN receipts r ON r.payment_id = p.id
         ORDER BY p.payment_date DESC, p.created_at DESC, p.id DESC`
      )
      .bind(...params, limit, offset),
    dbFinance
      .prepare(
        `SELECT COALESCE(SUM(amount_paid_paise), 0) AS total_collected_paise
         FROM payments
         ${postedClause}`
      )
      .bind(...postedParams),
  ]);
  return {
    total: Number(countRes.results[0]?.total ?? 0),
    totalCollectedPaise: Number(sumRes.results[0]?.total_collected_paise ?? 0),
    payments: (rowsRes.results || []).map((r) => ({
      id: r.id,
      studentId: r.student_id,
      amountPaidPaise: Number(r.amount_paid_paise),
      paymentMethod: r.payment_method,
      transactionReference: r.transaction_reference ?? null,
      status: r.status,
      paymentDate: r.payment_date,
      createdAt: r.created_at,
      receipt: r.receipt_id ? {
        id: r.receipt_id,
        receiptNumber: r.receipt_number,
        status: r.receipt_status,
      } : null,
    })),
  };
}

export async function createPaymentBatch(
  dbFinance,
  { payment, allocations, receipt, auditStatement }
) {
  const statements = [
    dbFinance
      .prepare(
        `INSERT INTO payments (
          id, student_id, amount_paid_paise, payment_method, transaction_reference,
          idempotency_key, status, payment_date, notes, recorded_by_user_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'POSTED', ?, ?, ?, ?)`
      )
      .bind(
        payment.id,
        payment.studentId,
        payment.amountPaidPaise,
        payment.paymentMethod,
        payment.transactionReference ?? null,
        payment.idempotencyKey ?? null,
        payment.paymentDate,
        payment.notes ?? null,
        payment.recordedByUserId ?? null,
        payment.createdAt
      ),
    ...allocations.map((a) =>
      dbFinance
        .prepare(
          'INSERT INTO payment_allocations (id, payment_id, invoice_id, allocated_amount_paise, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .bind(a.id, payment.id, a.invoiceId, a.allocatedAmountPaise, payment.createdAt)
    ),
    ...(receipt
      ? [
          dbFinance
            .prepare(
              `INSERT INTO receipts (id, receipt_number, payment_id, status, voided_at, issued_date, created_at)
               VALUES (?, ?, ?, 'ISSUED', NULL, ?, ?)`
            )
            .bind(receipt.id, receipt.receiptNumber, payment.id, receipt.issuedDate, receipt.createdAt),
        ]
      : []),
    auditStatement,
  ];
  return await dbFinance.batch(statements);
}

export async function listAllocationsPaginated(dbFinance, { paymentId, invoiceId, limit, offset }) {
  const where = [];
  const params = [];
  if (paymentId) {
    where.push('pa.payment_id = ?');
    params.push(paymentId);
  }
  if (invoiceId) {
    where.push('pa.invoice_id = ?');
    params.push(invoiceId);
  }
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [countRes, rowsRes] = await dbFinance.batch([
    dbFinance.prepare(`SELECT COUNT(*) AS total FROM payment_allocations pa ${clause}`).bind(...params),
    dbFinance
      .prepare(
        `SELECT pa.id, pa.payment_id, pa.invoice_id, pa.allocated_amount_paise, pa.created_at,
                p.status AS payment_status
         FROM payment_allocations pa
         INNER JOIN payments p ON p.id = pa.payment_id
         ${clause}
         ORDER BY pa.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset),
  ]);
  return {
    total: Number(countRes.results[0]?.total ?? 0),
    allocations: (rowsRes.results || []).map((r) => ({
      id: r.id,
      paymentId: r.payment_id,
      invoiceId: r.invoice_id,
      allocatedAmountPaise: Number(r.allocated_amount_paise),
      paymentStatus: r.payment_status,
      createdAt: r.created_at,
    })),
  };
}

export async function createAllocationBatch(dbFinance, { allocation, auditStatement }) {
  return await dbFinance.batch([
    dbFinance
      .prepare(
        'INSERT INTO payment_allocations (id, payment_id, invoice_id, allocated_amount_paise, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(
        allocation.id,
        allocation.paymentId,
        allocation.invoiceId,
        allocation.allocatedAmountPaise,
        allocation.createdAt
      ),
    auditStatement,
  ]);
}

export async function findAdjustmentById(dbFinance, id) {
  const r = await dbFinance
    .prepare(
      `SELECT id, student_id, enrollment_id, invoice_id, fee_component_id,
              adjustment_type, amount_paise, reason, idempotency_key, status,
              approved_by_user_id, voided_by_user_id, voided_at, void_reason,
              request_id, created_at
       FROM fee_adjustments WHERE id = ? LIMIT 1`
    )
    .bind(id)
    .first();
  if (!r) return null;
  return {
    id: r.id,
    studentId: r.student_id,
    enrollmentId: r.enrollment_id,
    invoiceId: r.invoice_id,
    feeComponentId: r.fee_component_id ?? null,
    adjustmentType: r.adjustment_type,
    amountPaise: Number(r.amount_paise),
    reason: r.reason,
    idempotencyKey: r.idempotency_key ?? null,
    status: r.status,
    approvedByUserId: r.approved_by_user_id,
    voidedByUserId: r.voided_by_user_id ?? null,
    voidedAt: r.voided_at ?? null,
    voidReason: r.void_reason ?? null,
    requestId: r.request_id ?? null,
    createdAt: r.created_at,
  };
}

export async function findAdjustmentByIdempotencyKey(dbFinance, idempotencyKey) {
  const row = await dbFinance
    .prepare('SELECT id FROM fee_adjustments WHERE idempotency_key = ? LIMIT 1')
    .bind(idempotencyKey)
    .first();
  return row ? await findAdjustmentById(dbFinance, row.id) : null;
}

export async function listAdjustmentsPaginated(dbFinance, { studentId, invoiceId, status, limit, offset }) {
  const where = [];
  const params = [];
  if (studentId) {
    where.push('student_id = ?');
    params.push(studentId);
  }
  if (invoiceId) {
    where.push('invoice_id = ?');
    params.push(invoiceId);
  }
  if (status) {
    where.push('status = ?');
    params.push(status);
  }
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [countRes, rowsRes] = await dbFinance.batch([
    dbFinance.prepare(`SELECT COUNT(*) AS total FROM fee_adjustments ${clause}`).bind(...params),
    dbFinance
      .prepare(
        `SELECT id, student_id, enrollment_id, invoice_id, fee_component_id,
                adjustment_type, amount_paise, reason, status, approved_by_user_id, created_at
         FROM fee_adjustments
         ${clause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset),
  ]);
  return {
    total: Number(countRes.results[0]?.total ?? 0),
    adjustments: (rowsRes.results || []).map((r) => ({
      id: r.id,
      studentId: r.student_id,
      enrollmentId: r.enrollment_id,
      invoiceId: r.invoice_id,
      feeComponentId: r.fee_component_id ?? null,
      adjustmentType: r.adjustment_type,
      amountPaise: Number(r.amount_paise),
      reason: r.reason,
      status: r.status,
      approvedByUserId: r.approved_by_user_id,
      createdAt: r.created_at,
    })),
  };
}

export async function createAdjustmentBatch(dbFinance, { adjustment, auditStatement }) {
  return await dbFinance.batch([
    dbFinance
      .prepare(
        `INSERT INTO fee_adjustments (
          id, student_id, enrollment_id, invoice_id, fee_component_id,
          adjustment_type, amount_paise, reason, idempotency_key, status,
          approved_by_user_id, voided_by_user_id, voided_at, void_reason,
          request_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, NULL, NULL, NULL, ?, ?)`
      )
      .bind(
        adjustment.id,
        adjustment.studentId,
        adjustment.enrollmentId,
        adjustment.invoiceId,
        adjustment.feeComponentId ?? null,
        adjustment.adjustmentType,
        adjustment.amountPaise,
        adjustment.reason,
        adjustment.idempotencyKey ?? null,
        adjustment.approvedByUserId,
        adjustment.requestId ?? null,
        adjustment.createdAt
      ),
    auditStatement,
  ]);
}

export async function voidAdjustmentBatch(
  dbFinance,
  { id, voidedByUserId, voidedAt, voidReason, auditStatement }
) {
  return await dbFinance.batch([
    dbFinance
      .prepare(
        `UPDATE fee_adjustments
         SET status = 'VOIDED', voided_by_user_id = ?, voided_at = ?, void_reason = ?
         WHERE id = ? AND status = 'POSTED'`
      )
      .bind(voidedByUserId, voidedAt, voidReason, id),
    auditStatement,
  ]);
}

export async function findReversalById(dbFinance, id) {
  const r = await dbFinance
    .prepare(
      `SELECT id, payment_id, reversed_amount_paise, reason, idempotency_key,
              reversed_by_user_id, request_id, created_at
       FROM payment_reversals WHERE id = ? LIMIT 1`
    )
    .bind(id)
    .first();
  if (!r) return null;
  return {
    id: r.id,
    paymentId: r.payment_id,
    reversedAmountPaise: Number(r.reversed_amount_paise),
    reason: r.reason,
    idempotencyKey: r.idempotency_key ?? null,
    reversedByUserId: r.reversed_by_user_id,
    requestId: r.request_id ?? null,
    createdAt: r.created_at,
  };
}

export async function findReversalByIdempotencyKey(dbFinance, idempotencyKey) {
  const row = await dbFinance
    .prepare('SELECT id FROM payment_reversals WHERE idempotency_key = ? LIMIT 1')
    .bind(idempotencyKey)
    .first();
  return row ? await findReversalById(dbFinance, row.id) : null;
}

export async function listReversalsPaginated(dbFinance, { paymentId, limit, offset }) {
  const where = paymentId ? 'WHERE payment_id = ?' : '';
  const params = paymentId ? [paymentId] : [];
  const [countRes, rowsRes] = await dbFinance.batch([
    dbFinance.prepare(`SELECT COUNT(*) AS total FROM payment_reversals ${where}`).bind(...params),
    dbFinance
      .prepare(
        `SELECT id, payment_id, reversed_amount_paise, reason, reversed_by_user_id, request_id, created_at
         FROM payment_reversals ${where}
         ORDER BY created_at DESC LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset),
  ]);
  return {
    total: Number(countRes.results[0]?.total ?? 0),
    reversals: (rowsRes.results || []).map((r) => ({
      id: r.id,
      paymentId: r.payment_id,
      reversedAmountPaise: Number(r.reversed_amount_paise),
      reason: r.reason,
      reversedByUserId: r.reversed_by_user_id,
      requestId: r.request_id ?? null,
      createdAt: r.created_at,
    })),
  };
}

export async function reversePaymentBatch(
  dbFinance,
  { reversal, auditStatement }
) {
  return await dbFinance.batch([
    dbFinance
      .prepare(
        `INSERT INTO payment_reversals (
          id, payment_id, reversed_amount_paise, reason, idempotency_key,
          reversed_by_user_id, request_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        reversal.id,
        reversal.paymentId,
        reversal.reversedAmountPaise,
        reversal.reason,
        reversal.idempotencyKey ?? null,
        reversal.reversedByUserId,
        reversal.requestId ?? null,
        reversal.createdAt
      ),
    dbFinance
      .prepare("UPDATE payments SET status = 'REVERSED' WHERE id = ? AND status = 'POSTED'")
      .bind(reversal.paymentId),
    dbFinance
      .prepare("UPDATE receipts SET status = 'VOIDED', voided_at = ? WHERE payment_id = ? AND status = 'ISSUED'")
      .bind(reversal.createdAt, reversal.paymentId),
    auditStatement,
  ]);
}

export async function findReceiptById(dbFinance, id) {
  const [receiptResult, allocationResult] = await dbFinance.batch([
    dbFinance.prepare(
      `SELECT r.id, r.receipt_number, r.payment_id, r.status, r.voided_at, r.issued_date, r.created_at,
              p.student_id, p.amount_paid_paise, p.payment_method, p.status AS payment_status,
              p.transaction_reference
       FROM receipts r
       INNER JOIN payments p ON p.id = r.payment_id
       WHERE r.id = ?`
    ).bind(id),
    dbFinance.prepare(
      `SELECT a.id, i.id AS invoice_id, i.invoice_number, a.allocated_amount_paise
       FROM receipts r
       INNER JOIN payments p ON p.id = r.payment_id
       INNER JOIN payment_allocations a ON a.payment_id = p.id
       INNER JOIN invoices i ON i.id = a.invoice_id AND i.student_id = p.student_id
       WHERE r.id = ?
       ORDER BY i.billing_year, i.billing_month, i.invoice_number`
    ).bind(id),
  ]);
  const row = receiptResult.results?.[0];
  if (!row) return null;

  return {
    id: row.id,
    receiptNumber: row.receipt_number,
    paymentId: row.payment_id,
    studentId: row.student_id,
    amountPaidPaise: Number(row.amount_paid_paise),
    paymentMethod: row.payment_method,
    transactionReference: row.transaction_reference ?? null,
    paymentStatus: row.payment_status,
    status: row.status,
    voidedAt: row.voided_at ?? null,
    issuedDate: row.issued_date,
    createdAt: row.created_at,
    allocations: allocationResult.results.map((allocation) => ({
      id: allocation.id,
      invoiceId: allocation.invoice_id,
      invoiceNumber: allocation.invoice_number,
      allocatedAmountPaise: Number(allocation.allocated_amount_paise),
    })),
  };
}

export async function listReceiptsPaginated(dbFinance, { paymentId, status, limit, offset }) {
  const where = [];
  const params = [];
  if (paymentId) {
    where.push('r.payment_id = ?');
    params.push(paymentId);
  }
  if (status) {
    where.push('r.status = ?');
    params.push(status);
  }
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [countRes, rowsRes] = await dbFinance.batch([
    dbFinance.prepare(`SELECT COUNT(*) AS total FROM receipts r ${clause}`).bind(...params),
    dbFinance
      .prepare(
        `SELECT r.id, r.receipt_number, r.payment_id, r.status, r.voided_at, r.issued_date, r.created_at,
                p.student_id, p.amount_paid_paise, p.payment_method, p.status AS payment_status
         FROM receipts r
         INNER JOIN payments p ON p.id = r.payment_id
         ${clause}
         ORDER BY r.issued_date DESC, r.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset),
  ]);
  return {
    total: Number(countRes.results[0]?.total ?? 0),
    receipts: (rowsRes.results || []).map((r) => ({
      id: r.id,
      receiptNumber: r.receipt_number,
      paymentId: r.payment_id,
      studentId: r.student_id,
      amountPaidPaise: Number(r.amount_paid_paise),
      paymentMethod: r.payment_method,
      paymentStatus: r.payment_status,
      status: r.status,
      voidedAt: r.voided_at ?? null,
      issuedDate: r.issued_date,
      createdAt: r.created_at,
    })),
  };
}

/** Keep balances invoice-scoped so a credit on one invoice cannot hide another invoice's dues. */
export async function getStudentBalanceAggregate(dbFinance, studentId) {
  const [ledgerRes, creditRes] = await dbFinance.batch([
    dbFinance
      .prepare(
        `SELECT COALESCE(SUM(i.total_amount_paise), 0) AS billed_paise,
                COALESCE(SUM(ledger.net_paise), 0) AS net_paise,
                COALESCE(SUM(ledger.paid_paise), 0) AS paid_paise,
                COALESCE(SUM(MAX(0, ledger.net_paise - ledger.paid_paise)), 0) AS outstanding_paise,
                (SELECT COALESCE(SUM(amount_paise), 0) FROM fee_adjustments
                 WHERE student_id = ? AND status = 'POSTED') AS adjustments_paise
         FROM invoices i
         INNER JOIN invoice_ledger_amounts ledger ON ledger.id = i.id
         WHERE i.student_id = ?`
      )
      .bind(studentId, studentId),
    dbFinance
      .prepare(
        `SELECT MAX(
                  0,
                  COALESCE((SELECT SUM(p.amount_paid_paise) FROM payments p WHERE p.student_id = ? AND p.status = 'POSTED'), 0)
                  - COALESCE((SELECT SUM(pa.allocated_amount_paise) FROM payment_allocations pa INNER JOIN payments p ON p.id = pa.payment_id WHERE p.student_id = ? AND p.status = 'POSTED'), 0)
                ) AS unallocated_credit_paise`
      )
      .bind(studentId, studentId),
  ]);

  const row = ledgerRes.results?.[0] || {};
  const creditRow = creditRes.results?.[0] || {};

  return {
    studentId,
    totalBilledPaise: Number(row.billed_paise ?? 0),
    totalAdjustmentsPaise: Number(row.adjustments_paise ?? 0),
    netPayablePaise: Number(row.net_paise ?? 0),
    totalPaidPaise: Number(row.paid_paise ?? 0),
    outstandingPaise: Number(row.outstanding_paise ?? 0),
    unallocatedCreditPaise: Number(creditRow.unallocated_credit_paise ?? 0),
  };
}

/** Aggregate the entire invoice ledger and posted payments independently of list pagination. */
export async function getFinanceDashboardTotals(dbFinance, { fromDate, throughDate }) {
  const [invoices, payments, months] = await dbFinance.batch([
    dbFinance.prepare(
      `SELECT COUNT(*) AS invoice_count,
              COALESCE(SUM(ledger.net_paise), 0) AS net_billed_paise,
              COALESCE(SUM(MIN(ledger.net_paise, ledger.paid_paise)), 0) AS applied_paise,
              COALESCE(SUM(MAX(0, ledger.net_paise - ledger.paid_paise)), 0) AS outstanding_paise,
              COUNT(CASE WHEN i.due_date < ? AND ledger.net_paise > ledger.paid_paise THEN 1 END) AS overdue_count
       FROM invoices i
       INNER JOIN invoice_ledger_amounts ledger ON ledger.id = i.id`
    ).bind(throughDate),
    dbFinance.prepare(
      `SELECT COUNT(*) AS posted_payment_count, COALESCE(SUM(amount_paid_paise), 0) AS collected_paise
       FROM payments WHERE status = 'POSTED'`
    ),
    dbFinance.prepare(
      `SELECT SUBSTR(payment_date, 1, 7) AS month, SUM(amount_paid_paise) AS amount_paise
       FROM payments WHERE status = 'POSTED' AND payment_date BETWEEN ? AND ?
       GROUP BY SUBSTR(payment_date, 1, 7)`
    ).bind(fromDate, throughDate),
  ]);

  const invoice = invoices.results[0] || {};
  const payment = payments.results[0] || {};
  return {
    invoiceCount: Number(invoice.invoice_count ?? 0),
    netBilledPaise: Number(invoice.net_billed_paise ?? 0),
    appliedPaise: Number(invoice.applied_paise ?? 0),
    outstandingPaise: Number(invoice.outstanding_paise ?? 0),
    overdueCount: Number(invoice.overdue_count ?? 0),
    postedPaymentCount: Number(payment.posted_payment_count ?? 0),
    collectedPaise: Number(payment.collected_paise ?? 0),
    monthlyPayments: (months.results || []).map((row) => ({
      month: row.month,
      amountPaise: Number(row.amount_paise ?? 0),
    })),
  };
}

// ============================================================================
// TEACHER PAYMENTS
// ============================================================================

function mapTeacherPaymentRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    voucherNumber: row.voucher_number,
    teacherProfileId: row.teacher_profile_id,
    academicSessionId: row.academic_session_id ?? null,
    billingMonth: Number(row.billing_month),
    billingYear: Number(row.billing_year),
    amountPaise: Number(row.amount_paise),
    paymentDate: row.payment_date,
    paymentMethod: row.payment_method,
    referenceNumber: row.reference_number ?? null,
    notes: row.notes ?? null,
    idempotencyKey: row.idempotency_key ?? null,
    status: row.status,
    recordedByUserId: row.recorded_by_user_id,
    reversedByUserId: row.reversed_by_user_id ?? null,
    reversedAt: row.reversed_at ?? null,
    reversalReason: row.reversal_reason ?? null,
    createdAt: row.created_at,
  };
}

export async function findTeacherPaymentById(dbFinance, id) {
  const row = await dbFinance
    .prepare(
      `SELECT id, voucher_number, teacher_profile_id, academic_session_id,
              billing_month, billing_year, amount_paise, payment_date,
              payment_method, reference_number, notes, idempotency_key, status,
              recorded_by_user_id, reversed_by_user_id, reversed_at,
              reversal_reason, created_at
       FROM teacher_payments
       WHERE id = ?
       LIMIT 1`
    )
    .bind(id)
    .first();
  return mapTeacherPaymentRow(row);
}

export async function findTeacherPaymentByIdempotencyKey(dbFinance, idempotencyKey) {
  const row = await dbFinance
    .prepare(
      `SELECT id, voucher_number, teacher_profile_id, academic_session_id,
              billing_month, billing_year, amount_paise, payment_date,
              payment_method, reference_number, notes, idempotency_key, status,
              recorded_by_user_id, reversed_by_user_id, reversed_at,
              reversal_reason, created_at
       FROM teacher_payments
       WHERE idempotency_key = ?
       LIMIT 1`
    )
    .bind(idempotencyKey)
    .first();
  return mapTeacherPaymentRow(row);
}

export async function listTeacherPaymentsPaginated(
  dbFinance,
  { teacherProfileId, billingMonth, billingYear, status, limit, offset }
) {
  const conditions = [];
  const params = [];

  if (teacherProfileId) {
    conditions.push('teacher_profile_id = ?');
    params.push(teacherProfileId);
  }
  if (billingMonth !== undefined) {
    conditions.push('billing_month = ?');
    params.push(billingMonth);
  }
  if (billingYear !== undefined) {
    conditions.push('billing_year = ?');
    params.push(billingYear);
  }
  if (status) {
    conditions.push('status = ?');
    params.push(status);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const postedWhere =
    conditions.length > 0
      ? `WHERE ${conditions.join(' AND ')} AND status = 'POSTED'`
      : `WHERE status = 'POSTED'`;

  const [countRes, sumRes, rowsRes] = await dbFinance.batch([
    dbFinance.prepare(`SELECT COUNT(*) AS total FROM teacher_payments ${whereClause}`).bind(...params),
    dbFinance
      .prepare(`SELECT COALESCE(SUM(amount_paise), 0) AS total_posted_paise FROM teacher_payments ${postedWhere}`)
      .bind(...params),
    dbFinance
      .prepare(
        `SELECT id, voucher_number, teacher_profile_id, academic_session_id,
                billing_month, billing_year, amount_paise, payment_date,
                payment_method, reference_number, notes, idempotency_key, status,
                recorded_by_user_id, reversed_by_user_id, reversed_at,
                reversal_reason, created_at
         FROM teacher_payments
         ${whereClause}
         ORDER BY payment_date DESC, created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset),
  ]);

  return {
    total: Number(countRes.results?.[0]?.total ?? 0),
    totalPostedPaise: Number(sumRes.results?.[0]?.total_posted_paise ?? 0),
    payments: (rowsRes.results || []).map(mapTeacherPaymentRow),
  };
}

export async function getNextTeacherVoucherNumber(dbFinance, billingYear, billingMonth) {
  const prefix = `TCH-${billingYear}${String(billingMonth).padStart(2, '0')}-`;
  const row = await dbFinance
    .prepare(
      `SELECT voucher_number
       FROM teacher_payments
       WHERE voucher_number LIKE ?
         AND SUBSTR(voucher_number, LENGTH(?) + 1) GLOB '[0-9]*'
       ORDER BY CAST(SUBSTR(voucher_number, LENGTH(?) + 1) AS INTEGER) DESC
       LIMIT 1`
    )
    .bind(`${prefix}%`, prefix, prefix)
    .first();

  let nextSeq = 1;
  if (row?.voucher_number) {
    const suffix = String(row.voucher_number).slice(prefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isInteger(parsed) && parsed >= 1) {
      nextSeq = parsed + 1;
    }
  }
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

export async function createTeacherPaymentBatch(dbFinance, payment, auditStatement) {
  return await dbFinance.batch([
    dbFinance
      .prepare(
        `INSERT INTO teacher_payments (
           id, voucher_number, teacher_profile_id, academic_session_id,
           billing_month, billing_year, amount_paise, payment_date,
           payment_method, reference_number, notes, idempotency_key, status,
           recorded_by_user_id, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?)`
      )
      .bind(
        payment.id,
        payment.voucherNumber,
        payment.teacherProfileId,
        payment.academicSessionId ?? null,
        payment.billingMonth,
        payment.billingYear,
        payment.amountPaise,
        payment.paymentDate,
        payment.paymentMethod,
        payment.referenceNumber ?? null,
        payment.notes ?? null,
        payment.idempotencyKey ?? null,
        payment.recordedByUserId,
        payment.createdAt
      ),
    auditStatement,
  ]);
}

export async function reverseTeacherPaymentBatch(
  dbFinance,
  { id, reversedByUserId, reversedAt, reversalReason, auditStatement }
) {
  return await dbFinance.batch([
    dbFinance
      .prepare(
        `UPDATE teacher_payments
         SET status = 'REVERSED',
             reversed_by_user_id = ?,
             reversed_at = ?,
             reversal_reason = ?
         WHERE id = ? AND status = 'POSTED'`
      )
      .bind(reversedByUserId, reversedAt, reversalReason, id),
    auditStatement,
  ]);
}
