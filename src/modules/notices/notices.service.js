import { nowIso, todayIsoDate } from '@/lib/dates/format';
import { toBooleanFlag } from '@/lib/dto/base';
import { createAuditOutboxStatement } from '@/modules/audit/audit.service';
import { toNoticeCountsDto, toNoticeDto, toNoticeDtoList } from '@/modules/notices/notices.dto';
import { resolveNoticeReadScope } from '@/modules/notices/notices.permissions';
import {
  createNoticeWithAudit,
  deleteNoticeWithAudit,
  findNoticeById,
  findNoticeByIdScoped,
  listNotices,
  updateNoticeWithAudit,
} from '@/modules/notices/notices.repository';

const AUDIT_ENTITY_TYPE = 'NOTICES';

export class NoticesServiceError extends Error {
  /**
   * @param {string} code
   * @param {number} status
   * @param {string} message
   * @param {unknown[] | null} [details]
   */
  constructor(code, status, message, details = null) {
    super(message);
    this.name = 'NoticesServiceError';
    this.code = code;
    this.status = status;
    this.details = Array.isArray(details) ? details : [];
  }
}

function resolveRequiredReadScope(session) {
  const scope = resolveNoticeReadScope(session);
  if (!scope.allowed) {
    throw new NoticesServiceError('FORBIDDEN', 403, 'You do not have permission to view notices.');
  }
  return scope;
}

/**
 * List notices honoring role-based visibility, expiry, student fee wall, and pin ordering.
 * Admins receive global `counts` from the same `DB_IDENTITY.batch([...])`.
 *
 * @param {{
 *   dbIdentity: import('@cloudflare/workers-types').D1Database,
 *   session: { activeRole?: string | null, assignedRoles?: string[], roles?: string[] },
 *   query: {
 *     page: number,
 *     pageSize: number,
 *     status?: string,
 *     audience?: string,
 *     category?: string,
 *     search?: string,
 *     includeExpired?: boolean,
 *   },
 *   nowDate?: Date,
 * }} params
 */
export async function listNoticesService({ dbIdentity, session, query, nowDate = new Date() }) {
  const scope = resolveRequiredReadScope(session);
  const todayIstDate = todayIsoDate({ nowDate });

  const { total, rows, globalCountsRow } = await listNotices({
    db: dbIdentity,
    isAdmin: scope.isAdmin,
    allowedAudiences: scope.allowedAudiences,
    excludeFeeCategory: scope.excludeFeeCategory,
    todayIstDate,
    status: query.status,
    audience: query.audience,
    category: query.category,
    search: query.search,
    includeExpired: scope.isAdmin ? (query.includeExpired ?? true) : false,
    page: query.page,
    pageSize: query.pageSize,
  });

  return {
    total,
    items: toNoticeDtoList(rows),
    isAdmin: scope.isAdmin,
    counts: scope.isAdmin ? toNoticeCountsDto(globalCountsRow) : null,
  };
}

/**
 * Retrieve a single notice by ID enforcing role visibility, expiry, and student fee wall.
 * Returns `404 NOT_FOUND` when missing or hidden from caller so existence is never leaked.
 *
 * @param {{
 *   dbIdentity: import('@cloudflare/workers-types').D1Database,
 *   session: { activeRole?: string | null, assignedRoles?: string[], roles?: string[] },
 *   id: string,
 *   nowDate?: Date,
 * }} params
 */
export async function getNoticeByIdService({ dbIdentity, session, id, nowDate = new Date() }) {
  const scope = resolveRequiredReadScope(session);
  const todayIstDate = todayIsoDate({ nowDate });

  const row = await findNoticeByIdScoped({
    db: dbIdentity,
    id,
    isAdmin: scope.isAdmin,
    allowedAudiences: scope.allowedAudiences,
    excludeFeeCategory: scope.excludeFeeCategory,
    todayIstDate,
  });

  if (!row) {
    throw new NoticesServiceError('NOT_FOUND', 404, 'Notice not found.');
  }

  return toNoticeDto(row);
}

/**
 * Create a new notice atomically with an `audit_outbox` `CREATE` event.
 * Auto-populates `publishedAt` when created with `status = 'PUBLISHED'`.
 * Omits raw body text from audit payloads.
 *
 * @param {{
 *   dbIdentity: import('@cloudflare/workers-types').D1Database,
 *   actorSession: { userId?: string | null },
 *   payload: {
 *     title: string,
 *     body: string,
 *     category: string,
 *     audience: string,
 *     isPinned: boolean,
 *     status: string,
 *     expiresAt?: string | null,
 *   },
 *   clientIp?: string | null,
 *   requestId?: string | null,
 *   nowDate?: Date,
 * }} params
 */
export async function createNoticeService({
  dbIdentity,
  actorSession,
  payload,
  clientIp = null,
  requestId = null,
  nowDate = new Date(),
}) {
  const timestamp = nowIso(nowDate);
  const actorUserId =
    typeof actorSession?.userId === 'string' && actorSession.userId.trim()
      ? actorSession.userId.trim()
      : null;
  if (!actorUserId) {
    throw new NoticesServiceError('UNAUTHENTICATED', 401, 'Authenticated user ID is required.');
  }
  const record = {
    id: crypto.randomUUID(),
    title: payload.title,
    body: payload.body,
    category: payload.category,
    audience: payload.audience,
    isPinned: Boolean(payload.isPinned),
    status: payload.status,
    publishedAt: payload.status === 'PUBLISHED' ? timestamp : null,
    expiresAt: payload.expiresAt ?? null,
    createdByUserId: actorUserId,
    updatedByUserId: actorUserId,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  const auditStatement = createAuditOutboxStatement(dbIdentity, {
    actorUserId,
    action: 'CREATE',
    entityType: AUDIT_ENTITY_TYPE,
    entityId: record.id,
    oldValues: null,
    newValues: {
      title: record.title,
      category: record.category,
      audience: record.audience,
      status: record.status,
      isPinned: record.isPinned,
      expiresAt: record.expiresAt,
      publishedAt: record.publishedAt,
      bodyLength: record.body.length,
    },
    ipAddress: clientIp,
    requestId,
    createdAt: timestamp,
  });

  await createNoticeWithAudit({
    db: dbIdentity,
    record,
    auditStatement,
  });

  return toNoticeDto(record);
}

/**
 * Update an existing notice atomically with an `audit_outbox` `UPDATE` event.
 * Sets `publishedAt` automatically only when transitioning from `DRAFT`/`ARCHIVED` -> `PUBLISHED`,
 * preserving any existing `publishedAt` on unrelated edits.
 *
 * @param {{
 *   dbIdentity: import('@cloudflare/workers-types').D1Database,
 *   actorSession: { userId?: string | null },
 *   id: string,
 *   payload: {
 *     title?: string,
 *     body?: string,
 *     category?: string,
 *     audience?: string,
 *     isPinned?: boolean,
 *     status?: string,
 *     expiresAt?: string | null,
 *   },
 *   clientIp?: string | null,
 *   requestId?: string | null,
 *   nowDate?: Date,
 * }} params
 */
export async function updateNoticeService({
  dbIdentity,
  actorSession,
  id,
  payload,
  clientIp = null,
  requestId = null,
  nowDate = new Date(),
}) {
  const existing = await findNoticeById({ db: dbIdentity, id });
  if (!existing) {
    throw new NoticesServiceError('NOT_FOUND', 404, 'Notice not found.');
  }

  const timestamp = nowIso(nowDate);
  const actorUserId = actorSession?.userId ?? null;
  const existingPinned = toBooleanFlag(existing.is_pinned);
  const existingExpiresAt = existing.expires_at ?? null;
  const existingPublishedAt = existing.published_at ?? null;

  const nextTitle = payload.title !== undefined ? payload.title : String(existing.title);
  const nextBody = payload.body !== undefined ? payload.body : String(existing.body);
  const nextCategory =
    payload.category !== undefined ? payload.category : String(existing.category);
  const nextAudience =
    payload.audience !== undefined ? payload.audience : String(existing.audience);
  const nextIsPinned =
    payload.isPinned !== undefined ? Boolean(payload.isPinned) : existingPinned;
  const nextStatus = payload.status !== undefined ? payload.status : String(existing.status);
  const nextExpiresAt =
    payload.expiresAt !== undefined ? payload.expiresAt : existingExpiresAt;

  const nextPublishedAt =
    existing.status !== 'PUBLISHED' && nextStatus === 'PUBLISHED'
      ? timestamp
      : existingPublishedAt;

  const changedFields = [];
  if (nextTitle !== String(existing.title)) changedFields.push('title');
  const bodyUpdated = nextBody !== String(existing.body);
  if (bodyUpdated) changedFields.push('body');
  if (nextCategory !== String(existing.category)) changedFields.push('category');
  if (nextAudience !== String(existing.audience)) changedFields.push('audience');
  if (nextIsPinned !== existingPinned) changedFields.push('isPinned');
  if (nextStatus !== String(existing.status)) changedFields.push('status');
  if (nextExpiresAt !== existingExpiresAt) changedFields.push('expiresAt');
  if (nextPublishedAt !== existingPublishedAt) changedFields.push('publishedAt');

  const auditStatement = createAuditOutboxStatement(dbIdentity, {
    actorUserId,
    action: 'UPDATE',
    entityType: AUDIT_ENTITY_TYPE,
    entityId: id,
    oldValues: {
      title: String(existing.title),
      category: String(existing.category),
      audience: String(existing.audience),
      status: String(existing.status),
      isPinned: existingPinned,
      expiresAt: existingExpiresAt,
    },
    newValues: {
      title: nextTitle,
      category: nextCategory,
      audience: nextAudience,
      status: nextStatus,
      isPinned: nextIsPinned,
      expiresAt: nextExpiresAt,
      publishedAt: nextPublishedAt,
      changedFields,
      bodyUpdated,
    },
    ipAddress: clientIp,
    requestId,
    createdAt: timestamp,
    onlyIfChanged: true,
  });

  const updated = await updateNoticeWithAudit({
    db: dbIdentity,
    id,
    title: nextTitle,
    body: nextBody,
    category: nextCategory,
    audience: nextAudience,
    isPinned: nextIsPinned,
    status: nextStatus,
    publishedAt: nextPublishedAt,
    expiresAt: nextExpiresAt,
    updatedByUserId: actorUserId,
    updatedAt: timestamp,
    auditStatement,
  });

  if (!updated) {
    throw new NoticesServiceError('NOT_FOUND', 404, 'Notice not found.');
  }

  return toNoticeDto({
    ...existing,
    title: nextTitle,
    body: nextBody,
    category: nextCategory,
    audience: nextAudience,
    is_pinned: nextIsPinned ? 1 : 0,
    status: nextStatus,
    published_at: nextPublishedAt,
    expires_at: nextExpiresAt,
    updated_by_user_id: actorUserId,
    updated_at: timestamp,
  });
}

/**
 * Permanently delete a notice atomically with an `audit_outbox` `DELETE` event.
 *
 * @param {{
 *   dbIdentity: import('@cloudflare/workers-types').D1Database,
 *   actorSession: { userId?: string | null },
 *   id: string,
 *   clientIp?: string | null,
 *   requestId?: string | null,
 *   nowDate?: Date,
 * }} params
 */
export async function deleteNoticeService({
  dbIdentity,
  actorSession,
  id,
  clientIp = null,
  requestId = null,
  nowDate = new Date(),
}) {
  const existing = await findNoticeById({ db: dbIdentity, id });
  if (!existing) {
    throw new NoticesServiceError('NOT_FOUND', 404, 'Notice not found.');
  }

  const auditStatement = createAuditOutboxStatement(dbIdentity, {
    actorUserId: actorSession?.userId ?? null,
    action: 'DELETE',
    entityType: AUDIT_ENTITY_TYPE,
    entityId: id,
    oldValues: {
      title: String(existing.title),
      category: String(existing.category),
      audience: String(existing.audience),
      status: String(existing.status),
      isPinned: toBooleanFlag(existing.is_pinned),
    },
    newValues: null,
    ipAddress: clientIp,
    requestId,
    createdAt: nowIso(nowDate),
    onlyIfChanged: true,
  });

  const deleted = await deleteNoticeWithAudit({
    db: dbIdentity,
    id,
    auditStatement,
  });

  if (!deleted) {
    throw new NoticesServiceError('NOT_FOUND', 404, 'Notice not found.');
  }

  return { id, deleted: true };
}
