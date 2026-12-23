import { mapDtoList, toBooleanFlag, toNullableString } from '@/lib/dto/base';

/**
 * @typedef {{
 *   id: string,
 *   title: string,
 *   body: string,
 *   category: 'GENERAL' | 'EXAM' | 'HOLIDAY' | 'EVENT' | 'URGENT' | 'FEE',
 *   audience: 'ALL' | 'STUDENTS' | 'PARENTS' | 'TEACHERS' | 'ADMINS',
 *   isPinned: boolean,
 *   status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED',
 *   publishedAt: string | null,
 *   expiresAt: string | null,
 *   createdByUserId: string | null,
 *   updatedByUserId: string | null,
 *   createdAt: string | null,
 *   updatedAt: string | null,
 * }} NoticeDto
 */

/**
 * @typedef {{
 *   total: number,
 *   published: number,
 *   draft: number,
 *   archived: number,
 *   pinned: number,
 * }} NoticeCountsDto
 */

/**
 * Normalize a raw `DB_IDENTITY.notices` row or record into `NoticeDto`.
 *
 * @param {Record<string, unknown> | null | undefined} row
 * @returns {NoticeDto | null}
 */
export function toNoticeDto(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    title: String(row.title),
    body: String(row.body),
    category: /** @type {NoticeDto['category']} */ (String(row.category)),
    audience: /** @type {NoticeDto['audience']} */ (String(row.audience)),
    isPinned: toBooleanFlag(row.is_pinned ?? row.isPinned),
    status: /** @type {NoticeDto['status']} */ (String(row.status)),
    publishedAt: toNullableString(row.published_at ?? row.publishedAt),
    expiresAt: toNullableString(row.expires_at ?? row.expiresAt),
    createdByUserId: toNullableString(row.created_by_user_id ?? row.createdByUserId),
    updatedByUserId: toNullableString(row.updated_by_user_id ?? row.updatedByUserId),
    createdAt: toNullableString(row.created_at ?? row.createdAt),
    updatedAt: toNullableString(row.updated_at ?? row.updatedAt),
  };
}

/**
 * Map a list of `notices` rows into `NoticeDto[]`.
 *
 * @param {Array<Record<string, unknown>> | null | undefined} rows
 * @returns {NoticeDto[]}
 */
export function toNoticeDtoList(rows) {
  return mapDtoList(rows, toNoticeDto).filter(Boolean);
}

/**
 * Normalize aggregate admin notice counts (converting SQLite NULL sums to `0`).
 *
 * @param {Record<string, unknown> | null | undefined} row
 * @returns {NoticeCountsDto}
 */
export function toNoticeCountsDto(row) {
  return {
    total: Number(row?.total ?? 0),
    published: Number(row?.published ?? 0),
    draft: Number(row?.draft ?? 0),
    archived: Number(row?.archived ?? 0),
    pinned: Number(row?.pinned ?? 0),
  };
}
