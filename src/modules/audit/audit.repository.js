import { toAuditLogDto } from '@/modules/audit/audit.dto';

/**
 * D1 repository helpers for central `DB_AUDIT.audit_logs`, `system_events`,
 * and domain-local `audit_outbox` tables.
 */

const CHUNK_SIZE = 90;

export const ALLOWED_AUDIT_ACTIONS = new Set([
  'CREATE',
  'UPDATE',
  'DELETE',
  'CORRECTION',
  'ALLOCATION',
  'REVERSAL',
  'REVOKE',
  'UNLINK',
]);

function chunkArray(items, chunkSize = CHUNK_SIZE) {
  const chunks = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Build an idempotent prepared INSERT statement for `DB_AUDIT.audit_logs`.
 * Uses `INSERT OR IGNORE` keyed on stable `audit_logs.id` so retries never create duplicates.
 *
 * @param {import('@cloudflare/workers-types').D1Database} auditDb
 * @param {{
 *   id: string,
 *   actorUserId?: string | null,
 *   action: string,
 *   entityType: string,
 *   entityId: string,
 *   oldValues?: string | null,
 *   newValues?: string | null,
 *   ipAddress?: string | null,
 *   requestId?: string | null,
 *   createdAt: string,
 * }} entry
 */
export function buildAuditInsertStatement(auditDb, entry) {
  if (!ALLOWED_AUDIT_ACTIONS.has(entry.action)) {
    throw new RangeError(`Invalid audit action "${entry.action}".`);
  }

  return auditDb
    .prepare(
      `INSERT OR IGNORE INTO audit_logs (
        id, actor_user_id, action, entity_type, entity_id,
        old_values, new_values, ip_address, request_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      entry.id,
      entry.actorUserId ?? null,
      entry.action,
      entry.entityType,
      entry.entityId,
      entry.oldValues ?? null,
      entry.newValues ?? null,
      entry.ipAddress ?? null,
      entry.requestId ?? null,
      entry.createdAt
    );
}

/**
 * Build a prepared INSERT statement for `DB_AUDIT.system_events`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} auditDb
 * @param {{
 *   id?: string,
 *   eventType: string,
 *   severity: 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL',
 *   sourceDomain: string,
 *   entityType?: string | null,
 *   entityId?: string | null,
 *   requestId?: string | null,
 *   payloadJson?: string | null,
 *   createdAt: string,
 * }} event
 */
export function buildSystemEventInsertStatement(auditDb, event) {
  return auditDb
    .prepare(
      `INSERT OR IGNORE INTO system_events (
        id, event_type, severity, source_domain, entity_type, entity_id,
        request_id, payload_json, resolved_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    )
    .bind(
      event.id || crypto.randomUUID(),
      event.eventType,
      event.severity,
      event.sourceDomain,
      event.entityType ?? null,
      event.entityId ?? null,
      event.requestId ?? null,
      event.payloadJson ?? null,
      event.createdAt
    );
}

/**
 * Build a prepared INSERT statement for a domain-local `audit_outbox` table inside a domain `batch([...])`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} domainDb
 * @param {{
 *   id: string,
 *   actorUserId?: string | null,
 *   action: string,
 *   entityType: string,
 *   entityId: string,
 *   oldValues?: string | null,
 *   newValues?: string | null,
 *   ipAddress?: string | null,
 *   requestId?: string | null,
 *   createdAt: string,
 *   onlyIfChanged?: boolean,
 * }} entry
 */
export function buildAuditOutboxInsertStatement(domainDb, entry) {
  if (!ALLOWED_AUDIT_ACTIONS.has(entry.action)) {
    throw new RangeError(`Invalid audit action "${entry.action}".`);
  }

  return domainDb
    .prepare(
      `INSERT INTO audit_outbox (
        id, actor_user_id, action, entity_type, entity_id,
        old_values, new_values, ip_address, request_id,
        status, attempts, last_error, created_at, delivered_at
      ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, NULL, ?, NULL
        WHERE (? = 0 OR changes() = 1)`
    )
    .bind(
      entry.id,
      entry.actorUserId ?? null,
      entry.action,
      entry.entityType,
      entry.entityId,
      entry.oldValues ?? null,
      entry.newValues ?? null,
      entry.ipAddress ?? null,
      entry.requestId ?? null,
      entry.createdAt,
      entry.onlyIfChanged ? 1 : 0
    );
}

/**
 * Insert a bounded batch of normalized audit entries idempotently into `DB_AUDIT.audit_logs`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} auditDb
 * @param {Array<Parameters<typeof buildAuditInsertStatement>[1]>} entries
 */
export async function insertAuditLogsIdempotentBatch(auditDb, entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }
  const statements = entries.map((entry) => buildAuditInsertStatement(auditDb, entry));
  return await auditDb.batch(statements);
}

/**
 * List central `DB_AUDIT.audit_logs` entries with bounded pagination and filters.
 *
 * @param {import('@cloudflare/workers-types').D1Database} auditDb
 * @param {{ limit: number, offset: number, action?: string, entityType?: string, actorUserId?: string, requestId?: string, fromDate?: string, toDate?: string }} filters
 */
export async function listAuditLogsPaginated(auditDb, filters) {
  const where = [];
  const params = [];

  if (filters.action) {
    where.push('action = ?');
    params.push(filters.action);
  }
  if (filters.entityType) {
    where.push('entity_type = ?');
    params.push(filters.entityType);
  }
  if (filters.actorUserId) {
    where.push('actor_user_id = ?');
    params.push(filters.actorUserId);
  }
  if (filters.requestId) {
    where.push('request_id = ?');
    params.push(filters.requestId);
  }
  if (filters.fromDate) {
    where.push('created_at >= ?');
    params.push(filters.fromDate);
  }
  if (filters.toDate) {
    where.push('created_at <= ?');
    const toDateBound = /^\d{4}-\d{2}-\d{2}$/.test(filters.toDate)
      ? `${filters.toDate}T23:59:59.999Z`
      : filters.toDate;
    params.push(toDateBound);
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRes, rowsRes] = await auditDb.batch([
    auditDb.prepare(`SELECT COUNT(*) AS total FROM audit_logs ${clause}`).bind(...params),
    auditDb
      .prepare(
        `SELECT id, actor_user_id, action, entity_type, entity_id,
                old_values, new_values, ip_address, request_id, created_at
         FROM audit_logs
         ${clause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, filters.limit, filters.offset),
  ]);

  return {
    total: Number(countRes.results[0]?.total ?? 0),
    logs: (rowsRes.results || []).map(toAuditLogDto),
  };
}

/**
 * Read a bounded batch of `PENDING` (and optionally `FAILED`) events from a domain `audit_outbox` table.
 *
 * @param {import('@cloudflare/workers-types').D1Database} domainDb
 * @param {number} [limit=25]
 * @param {boolean} [retryFailed=false]
 */
export async function listPendingOutboxEvents(domainDb, limit = 25, retryFailed = false) {
  const safeLimit = Math.min(50, Math.max(1, Number.parseInt(String(limit), 10) || 25));
  const { results } = await domainDb
    .prepare(
      `SELECT
         id, actor_user_id, action, entity_type, entity_id,
         old_values, new_values, ip_address, request_id,
         status, attempts, last_error, created_at, delivered_at
       FROM audit_outbox
       WHERE status = 'PENDING' OR (? = 1 AND status = 'FAILED')
       ORDER BY created_at ASC, id ASC
       LIMIT ?`
    )
    .bind(retryFailed ? 1 : 0, safeLimit)
    .all();

  return results || [];
}

/**
 * Mark delivered outbox events as `DELIVERED` in the source domain D1 using a batched `IN (...)` UPDATE.
 *
 * @param {import('@cloudflare/workers-types').D1Database} domainDb
 * @param {string[]} eventIds
 * @param {string} deliveredAt
 */
export async function markOutboxEventsDeliveredBatch(domainDb, eventIds, deliveredAt) {
  if (!Array.isArray(eventIds) || eventIds.length === 0) {
    return [];
  }
  const statements = chunkArray(eventIds).map((chunk) => {
    const placeholders = chunk.map(() => '?').join(', ');
    return domainDb
      .prepare(
        `UPDATE audit_outbox
         SET status = 'DELIVERED',
             delivered_at = ?,
             last_error = NULL
         WHERE id IN (${placeholders})
           AND status IN ('PENDING', 'FAILED')`
      )
      .bind(deliveredAt, ...chunk);
  });
  return await domainDb.batch(statements);
}

/**
 * Increment retry attempts and record sanitized error metadata on failed outbox deliveries
 * across both `PENDING` and `FAILED` rows (supporting `retryFailed: true` runs).
 * Marks `FAILED` when `attempts + 1 >= maxAttempts`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} domainDb
 * @param {string[]} eventIds
 * @param {string} errorMessage
 * @param {number} [maxAttempts=5]
 */
export async function recordOutboxDeliveryFailureBatch(domainDb, eventIds, errorMessage, maxAttempts = 5) {
  if (!Array.isArray(eventIds) || eventIds.length === 0) {
    return [];
  }
  const safeError = String(errorMessage || 'Audit delivery failed').slice(0, 500);
  const safeMax = Math.max(1, Number.parseInt(String(maxAttempts), 10) || 5);
  const statements = chunkArray(eventIds).map((chunk) => {
    const placeholders = chunk.map(() => '?').join(', ');
    return domainDb
      .prepare(
        `UPDATE audit_outbox
         SET attempts = attempts + 1,
             last_error = ?,
             status = CASE WHEN attempts + 1 >= ? THEN 'FAILED' ELSE 'PENDING' END
         WHERE id IN (${placeholders})
           AND status IN ('PENDING', 'FAILED')`
      )
      .bind(safeError, safeMax, ...chunk);
  });
  return await domainDb.batch(statements);
}

/**
 * Quarantine blank-ID poison rows in `audit_outbox` so they cannot stall queue head delivery.
 *
 * @param {import('@cloudflare/workers-types').D1Database} domainDb
 * @param {string} errorMessage
 */
export async function failBlankIdOutboxEvents(domainDb, errorMessage = 'MALFORMED_OUTBOX_EVENT_BLANK_ID') {
  const safeError = String(errorMessage).slice(0, 500);
  return await domainDb.batch([
    domainDb
      .prepare(
        `UPDATE audit_outbox
         SET attempts = attempts + 1,
             last_error = ?,
             status = 'FAILED'
         WHERE (id IS NULL OR length(trim(id)) = 0)
           AND status IN ('PENDING', 'FAILED')`
      )
      .bind(safeError),
  ]);
}

/**
 * Prune aged `DELIVERED` outbox rows in bounded chunks (`LIMIT 500`).
 *
 * @param {import('@cloudflare/workers-types').D1Database} domainDb
 * @param {string} cutoffIso
 * @param {number} [limit=500]
 */
export async function pruneDeliveredOutboxEvents(domainDb, cutoffIso, limit = 500) {
  const safeLimit = Math.min(500, Math.max(1, Number.parseInt(String(limit), 10) || 500));
  return await domainDb
    .prepare(
      `DELETE FROM audit_outbox
       WHERE id IN (
         SELECT id FROM audit_outbox
         WHERE status = 'DELIVERED'
           AND delivered_at IS NOT NULL
           AND delivered_at < ?
         LIMIT ?
       )`
    )
    .bind(cutoffIso, safeLimit)
    .run();
}

/**
 * Count `audit_outbox` rows grouped by delivery status for a single domain D1 database.
 *
 * @param {import('@cloudflare/workers-types').D1Database} domainDb
 * @returns {Promise<{ pending: number, failed: number, delivered: number }>}
 */
export async function countOutboxStatuses(domainDb) {
  const { results } = await domainDb
    .prepare('SELECT status, COUNT(*) AS cnt FROM audit_outbox GROUP BY status')
    .all();

  const counts = {
    pending: 0,
    failed: 0,
    delivered: 0,
  };

  for (const row of results || []) {
    const cnt = Number(row.cnt ?? 0);
    if (row.status === 'PENDING') counts.pending = cnt;
    else if (row.status === 'FAILED') counts.failed = cnt;
    else if (row.status === 'DELIVERED') counts.delivered = cnt;
  }

  return counts;
}
