import { toNullableString } from '@/lib/dto/base';

/**
 * @typedef {{
 *   id: string,
 *   actorUserId: string | null,
 *   action: string,
 *   entityType: string,
 *   entityId: string,
 *   oldValues: string | null,
 *   newValues: string | null,
 *   ipAddress: string | null,
 *   requestId: string | null,
 *   createdAt: string
 * }} AuditLogDto
 */

/**
 * @typedef {{
 *   domain: string,
 *   pending: number,
 *   failed: number,
 *   delivered: number
 * }} AuditOutboxDomainDto
 */

/**
 * Map a raw `DB_AUDIT.audit_logs` row into the canonical API DTO.
 *
 * @param {Record<string, unknown>} row
 * @returns {AuditLogDto}
 */
export function toAuditLogDto(row) {
  return {
    id: String(row.id),
    actorUserId: toNullableString(row.actor_user_id ?? row.actorUserId),
    action: String(row.action),
    entityType: String(row.entity_type ?? row.entityType),
    entityId: String(row.entity_id ?? row.entityId),
    oldValues: toNullableString(row.old_values ?? row.oldValues),
    newValues: toNullableString(row.new_values ?? row.newValues),
    ipAddress: toNullableString(row.ip_address ?? row.ipAddress),
    requestId: toNullableString(row.request_id ?? row.requestId),
    createdAt: String(row.created_at ?? row.createdAt),
  };
}

/**
 * Build the outbox status overview payload for `GET /api/v1/admin/audit/outbox`.
 *
 * @param {AuditOutboxDomainDto[]} domains
 * @returns {{ summary: { totalPending: number, totalFailed: number, totalDelivered: number }, domains: AuditOutboxDomainDto[] }}
 */
export function toAuditOutboxOverviewDto(domains) {
  let totalPending = 0;
  let totalFailed = 0;
  let totalDelivered = 0;

  const normalizedDomains = (domains || []).map((item) => {
    const pending = Number(item.pending ?? 0);
    const failed = Number(item.failed ?? 0);
    const delivered = Number(item.delivered ?? 0);
    totalPending += pending;
    totalFailed += failed;
    totalDelivered += delivered;
    return {
      domain: String(item.domain),
      pending,
      failed,
      delivered,
    };
  });

  return {
    summary: {
      totalPending,
      totalFailed,
      totalDelivered,
    },
    domains: normalizedDomains,
  };
}

/**
 * Shape audit outbox reconciliation results consistently.
 *
 * @param {{
 *   ok: boolean,
 *   error?: string,
 *   totalAttempted: number,
 *   totalDelivered: number,
 *   totalFailed: number,
 *   domains: Record<string, unknown>
 * }} result
 */
export function toAuditReconcileResultDto(result) {
  const dto = {
    ok: Boolean(result?.ok),
    totalAttempted: Number(result?.totalAttempted ?? 0),
    totalDelivered: Number(result?.totalDelivered ?? 0),
    totalFailed: Number(result?.totalFailed ?? 0),
    domains: result?.domains ?? {},
  };
  if (result?.error) {
    dto.error = String(result.error);
  }
  return dto;
}
