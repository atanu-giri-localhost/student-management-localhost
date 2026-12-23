import { z } from 'zod';
import { isoDateSchema, uuidSchema } from '@/lib/validation/common';

export const NOTICE_CATEGORIES = Object.freeze([
  'GENERAL',
  'EXAM',
  'HOLIDAY',
  'EVENT',
  'URGENT',
  'FEE',
]);

export const NOTICE_AUDIENCES = Object.freeze([
  'ALL',
  'STUDENTS',
  'PARENTS',
  'TEACHERS',
  'ADMINS',
]);

export const NOTICE_STATUSES = Object.freeze(['DRAFT', 'PUBLISHED', 'ARCHIVED']);

export const MAX_NOTICE_BODY_BYTES = 32_768; // 32 KiB headroom for 4000 UTF-8 chars

function emptyToUndefined(value) {
  if (value === '' || value === null) return undefined;
  return value;
}

function normalizeOptionalDate(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function parseOptionalBoolean(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return value;
}

const noticeTitleSchema = z
  .string()
  .trim()
  .min(2, 'Title must be at least 2 characters.')
  .max(160, 'Title must be at most 160 characters.');

const noticeBodySchema = z
  .string()
  .trim()
  .min(2, 'Body must be at least 2 characters.')
  .max(4000, 'Body must be at most 4000 characters.');

const optionalExpiresAtSchema = z.preprocess(
  normalizeOptionalDate,
  isoDateSchema.nullable().optional()
);

/** UUID v4 validator for notice route parameters. */
export const noticeIdSchema = uuidSchema;

/**
 * Payload schema for `POST /api/v1/notices` (`SUPER_ADMIN` / `COACHING_ADMIN`).
 */
export const createNoticeSchema = z
  .object({
    title: noticeTitleSchema,
    body: noticeBodySchema,
    category: z.enum(NOTICE_CATEGORIES).default('GENERAL'),
    audience: z.enum(NOTICE_AUDIENCES).default('ALL'),
    isPinned: z.boolean().default(false),
    status: z.enum(NOTICE_STATUSES).default('DRAFT'),
    expiresAt: optionalExpiresAtSchema,
  })
  .strict();

/**
 * Payload schema for `PATCH /api/v1/notices/[id]` (`SUPER_ADMIN` / `COACHING_ADMIN`).
 */
export const updateNoticeSchema = z
  .object({
    title: noticeTitleSchema.optional(),
    body: noticeBodySchema.optional(),
    category: z.enum(NOTICE_CATEGORIES).optional(),
    audience: z.enum(NOTICE_AUDIENCES).optional(),
    isPinned: z.boolean().optional(),
    status: z.enum(NOTICE_STATUSES).optional(),
    expiresAt: optionalExpiresAtSchema,
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one notice field must be provided for update.',
  });

/**
 * Query parameter schema for `GET /api/v1/notices`.
 */
export const listNoticesQuerySchema = z.object({
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).default(20)),
  status: z.preprocess(emptyToUndefined, z.enum(NOTICE_STATUSES).optional()),
  audience: z.preprocess(emptyToUndefined, z.enum(NOTICE_AUDIENCES).optional()),
  category: z.preprocess(emptyToUndefined, z.enum(NOTICE_CATEGORIES).optional()),
  search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  includeExpired: z.preprocess(parseOptionalBoolean, z.boolean().optional()),
});
