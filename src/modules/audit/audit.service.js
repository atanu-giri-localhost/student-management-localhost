import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { nowIso } from '@/lib/dates/format';
import {
  ALLOWED_AUDIT_ACTIONS,
  buildAuditInsertStatement,
  buildAuditOutboxInsertStatement,
  buildSystemEventInsertStatement,
  failBlankIdOutboxEvents,
  insertAuditLogsIdempotentBatch,
  listAuditLogsPaginated,
  listPendingOutboxEvents,
  markOutboxEventsDeliveredBatch,
  recordOutboxDeliveryFailureBatch,
} from '@/modules/audit/audit.repository';
import { AUDIT_OUTBOX_DOMAINS } from '@/modules/audit/audit.schemas';

const NORMALIZED_SENSITIVE_KEYS = new Set([
  'otp',
  'otpcode',
  'otphash',
  'token',
  'rawtoken',
  'tokenhash',
  'accesstoken',
  'refreshtoken',
  'sessiontoken',
  'password',
  'passwordhash',
  'newpassword',
  'currentpassword',
  'secret',
  'sessionsecret',
  'whatsappapikey',
  'transportapikey',
  'apikey',
  'authorization',
  'cookie',
  'setupcode',
  'studentsetuphash',
  'setuphash',
  'phone',
  'phonenormalized',
  'oldphonenormalized',
  'guardianphone',
  'emergencycontactphone',
  'emergencycontactname',
  'supportphone',
  'email',
  'supportemail',
  'fullname',
  'dateofbirth',
  'dob',
  'address',
  'residentialaddress',
  'notes',
  'remarks',
  'reason',
  'voidreason',
  'r2objectkey',
  'transactionreference',
]);

const SENSITIVE_KEY_PATTERNS = [
  /password/i,
  /secret/i,
  /api_?key/i,
  /(?:otp|token|setup)_?hash/i,
  /(?:access|refresh|session|raw)_?token/i,
  /setup_?code/i,
  /authorization/i,
];

function isSensitiveAuditKey(key) {
  const normalized = String(key).replace(/[_-]/g, '').toLowerCase();
  if (NORMALIZED_SENSITIVE_KEYS.has(normalized)) {
    return true;
  }
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

/**
 * Recursively strip sensitive fields from audit snapshots before JSON serialization.
 * Serializes `Date` instances to ISO-8601 strings instead of `{}`.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
export function redactAuditPayload(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactAuditPayload(item));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (isSensitiveAuditKey(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactAuditPayload(val);
      }
    }
    return out;
  }
  return value;
}

function serializeRedacted(value) {
  return value !== undefined && value !== null
    ? JSON.stringify(redactAuditPayload(value))
    : null;
}

/**
 * Serialize redacted old/new payloads and build an idempotent `DB_AUDIT.audit_logs` statement.
 *
 * @param {import('@cloudflare/workers-types').D1Database} auditDb
 * @param {{
 *   id?: string,
 *   actorUserId?: string | null,
 *   action: 'CREATE' | 'UPDATE' | 'DELETE' | 'CORRECTION' | 'ALLOCATION' | 'REVERSAL' | 'REVOKE' | 'UNLINK',
 *   entityType: string,
 *   entityId: string,
 *   oldValues?: unknown,
 *   newValues?: unknown,
 *   ipAddress?: string | null,
 *   requestId?: string | null,
 *   createdAt?: string,
 * }} params
 */
export function createAuditStatement(auditDb, params) {
  return buildAuditInsertStatement(auditDb, {
    id: params.id || crypto.randomUUID(),
    actorUserId: params.actorUserId ?? null,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    oldValues: serializeRedacted(params.oldValues),
    newValues: serializeRedacted(params.newValues),
    ipAddress: params.ipAddress ?? null,
    requestId: params.requestId ?? null,
    createdAt: params.createdAt || nowIso(),
  });
}

/**
 * Serialize redacted old/new payloads and build a prepared `audit_outbox` statement
 * for atomic insertion inside a domain D1 `batch([...])`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} domainDb
 * @param {{
 *   id?: string,
 *   actorUserId?: string | null,
 *   action: 'CREATE' | 'UPDATE' | 'DELETE' | 'CORRECTION' | 'ALLOCATION' | 'REVERSAL' | 'REVOKE' | 'UNLINK',
 *   entityType: string,
 *   entityId: string,
 *   oldValues?: unknown,
 *   newValues?: unknown,
 *   ipAddress?: string | null,
 *   requestId?: string | null,
 *   createdAt?: string,
 *   onlyIfChanged?: boolean,
 * }} params
 */
export function createAuditOutboxStatement(domainDb, params) {
  return buildAuditOutboxInsertStatement(domainDb, {
    id: params.id || crypto.randomUUID(),
    actorUserId: params.actorUserId ?? null,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    oldValues: serializeRedacted(params.oldValues),
    newValues: serializeRedacted(params.newValues),
    ipAddress: params.ipAddress ?? null,
    requestId: params.requestId ?? null,
    createdAt: params.createdAt || nowIso(),
    onlyIfChanged: params.onlyIfChanged ?? false,
  });
}

/**
 * Validate and normalize a raw `audit_outbox` row for central `DB_AUDIT.audit_logs` delivery.
 *
 * @param {Record<string, unknown>} row
 */
export function normalizeOutboxEvent(row) {
  if (!row || typeof row !== 'object') {
    return { ok: false, reason: 'Outbox row is not an object.' };
  }
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  const action = typeof row.action === 'string' ? row.action.trim() : '';
  const entityType = typeof row.entity_type === 'string' ? row.entity_type.trim() : '';
  const entityId = typeof row.entity_id === 'string' ? row.entity_id.trim() : '';
  const createdAt = typeof row.created_at === 'string' ? row.created_at.trim() : '';

  if (!id || !ALLOWED_AUDIT_ACTIONS.has(action) || !entityType || !entityId || !createdAt) {
    return { ok: false, reason: 'Malformed outbox event fields.' };
  }

  return {
    ok: true,
    entry: {
      id,
      actorUserId: typeof row.actor_user_id === 'string' ? row.actor_user_id : null,
      action,
      entityType,
      entityId,
      oldValues: typeof row.old_values === 'string' ? row.old_values : null,
      newValues: typeof row.new_values === 'string' ? row.new_values : null,
      ipAddress: typeof row.ip_address === 'string' ? row.ip_address : null,
      requestId: typeof row.request_id === 'string' ? row.request_id : null,
      createdAt,
    },
  };
}

async function emitOutboxFailureSystemEvents(auditDb, sourceDomain, events, errorCode, createdAt) {
  if (!Array.isArray(events) || events.length === 0) {
    return;
  }
  try {
    const statements = events.map((evt) =>
      buildSystemEventInsertStatement(auditDb, {
        eventType: 'OUTBOX_PERMANENT_FAILURE',
        severity: 'ERROR',
        sourceDomain: sourceDomain || 'UNKNOWN_DOMAIN',
        entityType: typeof evt.entity_type === 'string' && evt.entity_type.trim() ? evt.entity_type.trim() : 'AUDIT_OUTBOX',
        entityId: typeof evt.id === 'string' && evt.id.trim() ? evt.id.trim() : null,
        requestId: typeof evt.request_id === 'string' ? evt.request_id : null,
        payloadJson: JSON.stringify({
          errorCode,
          attempts: Number(evt.attempts ?? 0) + 1,
          originalAction: evt.action ?? null,
        }),
        createdAt,
      })
    );
    await auditDb.batch(statements);
  } catch {
    // System-event logging must never block or throw outbox reconciliation.
  }
}

/**
 * Deliver a bounded batch of `PENDING` outbox events from one domain D1 into `DB_AUDIT.audit_logs`.
 * Central `INSERT OR IGNORE` runs before marking source events `DELIVERED`.
 * Isolates poison entries when multi-row central batch fails, marks blank-ID rows `FAILED`,
 * returns `PARTIAL_FAILURE` when partial failures/malformed rows occur, and logs permanent
 * `FAILED` transitions into `DB_AUDIT.system_events`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} domainDb
 * @param {import('@cloudflare/workers-types').D1Database} auditDb
 * @param {{ batchSize?: number, maxAttempts?: number, deliveredAt?: string, retryFailed?: boolean, sourceDomain?: string }} [options]
 */
export async function deliverDomainOutboxBatch(domainDb, auditDb, options = {}) {
  const batchSize = Math.min(50, Math.max(1, Number(options.batchSize) || 25));
  const maxAttempts = Math.min(20, Math.max(1, Number(options.maxAttempts) || 5));
  const deliveredAt = options.deliveredAt || nowIso();
  const sourceDomain = options.sourceDomain || 'UNKNOWN_DOMAIN';

  let pendingRows;
  try {
    pendingRows = await listPendingOutboxEvents(domainDb, batchSize, options.retryFailed);
  } catch (err) {
    if (
      sourceDomain === D1_BINDINGS.PERFORMANCE &&
      typeof err?.message === 'string' &&
      err.message.includes('no such table')
    ) {
      return {
        status: 'OK',
        attempted: 0,
        delivered: 0,
        failed: 0,
      };
    }
    return {
      status: 'SOURCE_READ_FAILED',
      attempted: 0,
      delivered: 0,
      failed: 0,
    };
  }

  if (pendingRows.length === 0) {
    return {
      status: 'OK',
      attempted: 0,
      delivered: 0,
      failed: 0,
    };
  }

  const validItems = [];
  const malformedRows = [];
  const blankIdRows = [];

  for (const row of pendingRows) {
    const normalized = normalizeOutboxEvent(row);
    if (normalized.ok) {
      validItems.push({ row, entry: normalized.entry });
    } else if (typeof row?.id === 'string' && row.id.trim()) {
      malformedRows.push(row);
    } else {
      blankIdRows.push(row);
    }
  }

  const malformedIds = malformedRows.map((r) => r.id.trim());
  const permanentMalformed = [...malformedRows, ...blankIdRows];

  if (blankIdRows.length > 0) {
    try {
      await failBlankIdOutboxEvents(domainDb, 'MALFORMED_OUTBOX_EVENT_BLANK_ID');
    } catch {
      // Best-effort failure marking for blank-ID records.
    }
  }

  if (malformedIds.length > 0) {
    try {
      await recordOutboxDeliveryFailureBatch(domainDb, malformedIds, 'MALFORMED_OUTBOX_EVENT', 1);
    } catch {
      // Best-effort failure marking for malformed records.
    }
  }

  if (permanentMalformed.length > 0) {
    await emitOutboxFailureSystemEvents(
      auditDb,
      sourceDomain,
      permanentMalformed,
      'MALFORMED_OUTBOX_EVENT',
      deliveredAt
    );
  }

  const malformedFailedCount = malformedIds.length + blankIdRows.length;

  if (validItems.length === 0) {
    return {
      status: 'MALFORMED_ONLY',
      attempted: pendingRows.length,
      delivered: 0,
      failed: malformedFailedCount,
    };
  }

  const validEntries = validItems.map((item) => item.entry);
  let succeededItems = validItems;
  let failedItems = [];

  try {
    await insertAuditLogsIdempotentBatch(auditDb, validEntries);
  } catch {
    if (validItems.length === 1) {
      succeededItems = [];
      failedItems = validItems;
    } else {
      succeededItems = [];
      failedItems = [];
      for (const item of validItems) {
        try {
          await insertAuditLogsIdempotentBatch(auditDb, [item.entry]);
          succeededItems.push(item);
        } catch {
          failedItems.push(item);
        }
      }
    }
  }

  if (failedItems.length > 0) {
    const failedIds = failedItems.map((item) => item.entry.id);
    try {
      await recordOutboxDeliveryFailureBatch(
        domainDb,
        failedIds,
        'CENTRAL_AUDIT_INSERT_FAILED',
        maxAttempts
      );
    } catch {
      // Preserve pending rows if source D1 also fails.
    }

    const newlyPermanentFailed = failedItems
      .filter((item) => item.row.status !== 'FAILED' && Number(item.row.attempts ?? 0) + 1 >= maxAttempts)
      .map((item) => item.row);

    if (newlyPermanentFailed.length > 0) {
      await emitOutboxFailureSystemEvents(
        auditDb,
        sourceDomain,
        newlyPermanentFailed,
        'CENTRAL_AUDIT_INSERT_FAILED',
        deliveredAt
      );
    }
  }

  if (succeededItems.length === 0) {
    return {
      status: 'CENTRAL_INSERT_FAILED',
      attempted: pendingRows.length,
      delivered: 0,
      failed: failedItems.length + malformedFailedCount,
    };
  }

  const succeededIds = succeededItems.map((item) => item.entry.id);
  try {
    await markOutboxEventsDeliveredBatch(domainDb, succeededIds, deliveredAt);
  } catch {
    return {
      status: 'SOURCE_MARK_FAILED',
      attempted: pendingRows.length,
      delivered: succeededIds.length,
      failed: failedItems.length + malformedFailedCount,
    };
  }

  const hasFailures = failedItems.length > 0 || malformedFailedCount > 0;
  return {
    status: hasFailures ? 'PARTIAL_FAILURE' : 'OK',
    attempted: pendingRows.length,
    delivered: succeededIds.length,
    failed: failedItems.length + malformedFailedCount,
  };
}

/**
 * Record a routine, non-critical audit event directly to `DB_AUDIT.audit_logs`.
 * Failures are logged safely and never fail the caller's business operation.
 * Critical security/financial/attendance-correction mutations MUST use `createAuditOutboxStatement` instead.
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {Parameters<typeof createAuditStatement>[1]} params
 */
export async function recordBestEffortAudit(workerEnv, params) {
  try {
    const auditDb = getDomainDb(workerEnv, D1_BINDINGS.AUDIT);
    const stmt = createAuditStatement(auditDb, params);
    await stmt.run();
    return { ok: true };
  } catch {
    console.warn(
      JSON.stringify({
        level: 'WARN',
        event: 'BEST_EFFORT_AUDIT_FAILED',
        action: params?.action ?? null,
        entityType: params?.entityType ?? null,
        requestId: params?.requestId ?? null,
      })
    );
    return { ok: false };
  }
}

/**
 * List central `DB_AUDIT.audit_logs` entries with bounded pagination and filters.
 *
 * @param {import('@cloudflare/workers-types').D1Database} auditDb
 * @param {{ page: number, pageSize: number, action?: string, entityType?: string, actorUserId?: string, requestId?: string, fromDate?: string, toDate?: string }} query
 */
export async function listAuditLogsService(auditDb, query) {
  return await listAuditLogsPaginated(auditDb, {
    action: query.action,
    entityType: query.entityType,
    actorUserId: query.actorUserId,
    requestId: query.requestId,
    fromDate: query.fromDate,
    toDate: query.toDate,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
}

/**
 * Reconcile pending critical `audit_outbox` events across designated domain D1s into `DB_AUDIT.audit_logs`.
 * Processes each domain independently with bounded batches.
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {{ domains?: string[], batchSize?: number, maxAttempts?: number, retryFailed?: boolean }} [options]
 */
export async function reconcileAuditOutboxes(workerEnv, options = {}) {
  const targetDomains =
    Array.isArray(options.domains) && options.domains.length > 0
      ? options.domains
      : AUDIT_OUTBOX_DOMAINS;

  let auditDb;
  try {
    auditDb = getDomainDb(workerEnv, D1_BINDINGS.AUDIT);
  } catch {
    return {
      ok: false,
      error: 'AUDIT_DB_UNAVAILABLE',
      totalAttempted: 0,
      totalDelivered: 0,
      totalFailed: 0,
      domains: {},
    };
  }

  const results = {};
  let totalAttempted = 0;
  let totalDelivered = 0;
  let totalFailed = 0;
  let allOk = true;

  for (const domainBinding of targetDomains) {
    let domainDb;
    try {
      domainDb = getDomainDb(workerEnv, domainBinding);
    } catch {
      allOk = false;
      results[domainBinding] = {
        status: 'BINDING_UNAVAILABLE',
        attempted: 0,
        delivered: 0,
        failed: 0,
      };
      continue;
    }

    const summary = await deliverDomainOutboxBatch(domainDb, auditDb, {
      batchSize: options.batchSize,
      maxAttempts: options.maxAttempts,
      retryFailed: options.retryFailed,
      sourceDomain: domainBinding,
    });
    if (summary.status !== 'OK') {
      allOk = false;
    }
    totalAttempted += summary.attempted;
    totalDelivered += summary.delivered;
    totalFailed += summary.failed;
    results[domainBinding] = summary;
  }

  return {
    ok: allOk,
    totalAttempted,
    totalDelivered,
    totalFailed,
    domains: results,
  };
}
