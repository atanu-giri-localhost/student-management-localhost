import { z } from 'zod';
import { e164PhoneSchema, nonEmptyTrimmedString, paginationSchema, uuidSchema } from '@/lib/validation/common';

export const RELATIONSHIP_TYPES = ['Father', 'Mother', 'Guardian'];
export const VERIFICATION_STATUSES = ['VERIFIED', 'PENDING'];

export const parentIdSchema = uuidSchema;

export const listParentsQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
});

export const createParentProfileSchema = z
  .object({
    userId: uuidSchema.optional(),
    loginPhone: e164PhoneSchema.optional(),
    fullName: nonEmptyTrimmedString(150, 'Full name'),
    phoneNormalized: e164PhoneSchema,
    email: z.string().trim().email('Invalid email address.').max(255).nullable().optional(),
    relationshipType: z.enum(RELATIONSHIP_TYPES),
  })
  .strict();

export const updateParentProfileSchema = z
  .object({
    fullName: nonEmptyTrimmedString(150, 'Full name').optional(),
    phoneNormalized: e164PhoneSchema.optional(),
    email: z.string().trim().email('Invalid email address.').max(255).nullable().optional(),
    relationshipType: z.enum(RELATIONSHIP_TYPES).optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided for update.',
  });

export const linkParentStudentSchema = z
  .object({
    studentId: uuidSchema,
    isPrimary: z.boolean().default(true),
    verificationStatus: z.enum(VERIFICATION_STATUSES).default('VERIFIED'),
  })
  .strict();

export const updateParentStudentLinkSchema = z
  .object({
    isPrimary: z.boolean().optional(),
    verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
  })
  .strict()
  .refine((val) => val.isPrimary !== undefined || val.verificationStatus !== undefined, {
    message: 'At least one field (isPrimary or verificationStatus) must be provided.',
  });
