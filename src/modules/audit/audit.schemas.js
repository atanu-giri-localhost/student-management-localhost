import { z } from 'zod';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { isoDateSchema, paginationSchema, uuidSchema } from '@/lib/validation/common';

export const AUDIT_OUTBOX_DOMAINS = Object.freeze([
  D1_BINDINGS.IDENTITY,
  D1_BINDINGS.STUDENTS,
  D1_BINDINGS.ATTENDANCE,
  D1_BINDINGS.PERFORMANCE,
  D1_BINDINGS.FINANCE,
]);

export const reconcileAuditSchema = z
  .object({
    domains: z
      .array(
        z.enum([
          D1_BINDINGS.IDENTITY,
          D1_BINDINGS.STUDENTS,
          D1_BINDINGS.ATTENDANCE,
          D1_BINDINGS.PERFORMANCE,
          D1_BINDINGS.FINANCE,
        ])
      )
      .min(1)
      .max(5)
      .optional(),
    batchSize: z.coerce.number().int().min(1).max(50).default(25),
    retryFailed: z.boolean().default(false),
    maxAttempts: z.coerce.number().int().min(1).max(20).default(5),
  })
  .strict();

export const AUDIT_ACTIONS = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'CORRECTION',
  'ALLOCATION',
  'REVERSAL',
  'REVOKE',
  'UNLINK',
];

export const listAuditLogsQuerySchema = paginationSchema.extend({
  action: z.enum(AUDIT_ACTIONS).optional(),
  entityType: z.string().trim().max(64).optional(),
  actorUserId: uuidSchema.optional(),
  requestId: z.string().trim().max(64).optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
});
