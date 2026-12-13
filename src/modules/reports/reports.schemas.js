import { z } from 'zod';
import { isoDateSchema, paginationSchema, uuidSchema } from '@/lib/validation/common';
import { INVOICE_STATUSES, PAYMENT_METHODS } from '@/modules/finance/finance.schemas';
import { EXAM_TYPES } from '@/modules/performance/performance.schemas';
import { STUDENT_LIFECYCLE_STATUSES } from '@/modules/students/students.schemas';

/**
 * Query schemas for read-only reporting endpoints under `/api/v1/reports/*`.
 *
 * `format` selects between a paginated JSON envelope (`json`) and a downloadable
 * CSV export (`csv`). `pageSize` is bounded for JSON; CSV exports use a larger
 * server-side cap applied in the route layer.
 */

const formatSchema = z.enum(['json', 'csv']).default('json');

const optionalBooleanQuerySchema = z
  .union([z.boolean(), z.enum(['1', 'true', '0', 'false'])])
  .transform((val) => val === true || val === '1' || val === 'true')
  .optional();

export const reportStudentsQuerySchema = paginationSchema.extend({
  format: formatSchema,
  search: z.string().trim().max(100).optional(),
  lifecycleStatus: z.enum(STUDENT_LIFECYCLE_STATUSES).optional(),
  classId: uuidSchema.optional(),
  academicSessionId: uuidSchema.optional(),
  rollNumber: z.string().trim().max(20).optional(),
});

export const reportAttendanceQuerySchema = paginationSchema
  .extend({
    format: formatSchema,
    academicSessionId: uuidSchema.optional(),
    classId: uuidSchema.optional(),
    subjectId: uuidSchema.optional(),
    registerType: z.enum(['DAILY', 'PERIOD']).default('DAILY'),
    fromDate: isoDateSchema.optional(),
    toDate: isoDateSchema.optional(),
  })
  .refine((val) => !val.fromDate || !val.toDate || val.toDate >= val.fromDate, {
    message: 'toDate must be on or after fromDate.',
    path: ['toDate'],
  });

export const reportExaminationsQuerySchema = paginationSchema.extend({
  format: formatSchema,
  academicSessionId: uuidSchema.optional(),
  examType: z.enum(EXAM_TYPES).optional(),
  isPublished: optionalBooleanQuerySchema,
});

export const reportFeesOutstandingQuerySchema = paginationSchema.extend({
  format: formatSchema,
  studentId: uuidSchema.optional(),
  enrollmentId: uuidSchema.optional(),
  academicSessionId: uuidSchema.optional(),
  classId: uuidSchema.optional(),
  overdue: optionalBooleanQuerySchema,
  status: z.enum(INVOICE_STATUSES).optional(),
  billingYear: z.coerce.number().int().min(2000).max(2100).optional(),
  billingMonth: z.coerce.number().int().min(1).max(12).optional(),
});

export const reportFeeCollectionQuerySchema = paginationSchema
  .extend({
    format: formatSchema,
    studentId: uuidSchema.optional(),
    status: z.enum(['POSTED', 'REVERSED']).optional(),
    paymentMethod: z.enum(PAYMENT_METHODS).optional(),
    fromDate: isoDateSchema.optional(),
    toDate: isoDateSchema.optional(),
  })
  .refine((val) => !val.fromDate || !val.toDate || val.toDate >= val.fromDate, {
    message: 'toDate must be on or after fromDate.',
    path: ['toDate'],
  });