import { z } from 'zod';
import {
  e164PhoneSchema,
  isoDateSchema,
  nonEmptyTrimmedString,
  paginationSchema,
  uuidSchema,
} from '@/lib/validation/common';

export const STUDENT_LIFECYCLE_STATUSES = ['ACTIVE', 'INACTIVE', 'ALUMNI', 'LEFT'];
export const STUDENT_GENDERS = ['Male', 'Female', 'Other'];
export const STUDENT_BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Other'];

export const studentIdSchema = uuidSchema;

export const listStudentsQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  lifecycleStatus: z.enum(STUDENT_LIFECYCLE_STATUSES).optional(),
  gender: z.enum(STUDENT_GENDERS).optional(),
  bloodGroup: z.string().trim().max(10).optional(),
  classId: uuidSchema.optional(),
  academicSessionId: uuidSchema.optional(),
  rollNumber: z.string().trim().max(20).optional(),
});

export const createStudentSchema = z
  .object({
    userId: uuidSchema.nullable().optional(),
    loginPhone: e164PhoneSchema.nullable().optional(),
    admissionNumber: nonEmptyTrimmedString(50, 'Admission number'),
    fullName: nonEmptyTrimmedString(150, 'Full name'),
    dateOfBirth: isoDateSchema,
    gender: z.enum(STUDENT_GENDERS),
    bloodGroup: z.string().trim().max(10).nullable().optional(),
    photoFileId: uuidSchema.nullable().optional(),
    contactPhone: e164PhoneSchema.nullable().optional(),
    residentialAddress: z.string().trim().max(500).nullable().optional(),
    emergencyContactName: nonEmptyTrimmedString(150, 'Emergency contact name'),
    emergencyContactPhone: e164PhoneSchema,
    lifecycleStatus: z.enum(STUDENT_LIFECYCLE_STATUSES).default('ACTIVE'),
    admissionDate: isoDateSchema,
    autoCreateLogin: z.boolean().optional(),
    allowDuplicateIdentity: z.boolean().optional().default(false),
  })
  .strict();

export const updateStudentSchema = z
  .object({
    userId: uuidSchema.nullable().optional(),
    loginPhone: e164PhoneSchema.nullable().optional(),
    fullName: nonEmptyTrimmedString(150, 'Full name').optional(),
    gender: z.enum(STUDENT_GENDERS).optional(),
    bloodGroup: z.string().trim().max(10).nullable().optional(),
    photoFileId: uuidSchema.nullable().optional(),
    contactPhone: e164PhoneSchema.nullable().optional(),
    residentialAddress: z.string().trim().max(500).nullable().optional(),
    emergencyContactName: nonEmptyTrimmedString(150, 'Emergency contact name').optional(),
    emergencyContactPhone: e164PhoneSchema.optional(),
    lifecycleStatus: z.enum(STUDENT_LIFECYCLE_STATUSES).optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided for update.',
  });

export const studentLifecycleSchema = z
  .object({
    lifecycleStatus: z.enum(STUDENT_LIFECYCLE_STATUSES),
  })
  .strict();

export const ENROLLMENT_STATUSES = ['ACTIVE', 'PROMOTED', 'REPEATED', 'TRANSFERRED', 'LEFT'];

export const enrollmentIdSchema = uuidSchema;

export const listEnrollmentsQuerySchema = paginationSchema.extend({
  studentId: uuidSchema.optional(),
  academicSessionId: uuidSchema.optional(),
  classId: uuidSchema.optional(),
  enrollmentStatus: z.enum(ENROLLMENT_STATUSES).optional(),
});

export const createEnrollmentSchema = z
  .object({
    studentId: uuidSchema,
    academicSessionId: uuidSchema,
    classId: uuidSchema,
    rollNumber: z
      .string()
      .trim()
      .max(20)
      .nullable()
      .optional()
      .transform((val) => (val === '' || val === undefined ? null : val)),
    enrollmentStatus: z.enum(ENROLLMENT_STATUSES).default('ACTIVE'),
    startDate: isoDateSchema,
    endDate: isoDateSchema.nullable().optional(),
  })
  .strict()
  .refine((val) => !val.endDate || val.endDate >= val.startDate, {
    message: 'End date must be on or after start date.',
    path: ['endDate'],
  });

export const promoteEnrollmentSchema = z
  .object({
    academicSessionId: uuidSchema,
    classId: uuidSchema,
    rollNumber: z
      .string()
      .trim()
      .max(20)
      .nullable()
      .optional()
      .transform((val) => (val === '' || val === undefined ? null : val)),
    startDate: isoDateSchema,
    newStatus: z.enum(['PROMOTED', 'REPEATED']).default('PROMOTED'),
  })
  .strict();

export const bulkPromoteEnrollmentsSchema = z
  .object({
    sourceSessionId: uuidSchema,
    targetSessionId: uuidSchema,
    startDate: isoDateSchema,
    items: z
      .array(
        z
          .object({
            enrollmentId: uuidSchema,
            targetClassId: uuidSchema,
            rollNumber: z.string().trim().min(1).max(20),
            outcome: z.enum(['PROMOTED', 'REPEATED']),
          })
          .strict()
      )
      .min(1)
      .max(200),
  })
  .strict()
  .refine((data) => data.sourceSessionId !== data.targetSessionId, {
    message: 'Target academic session must be different from source academic session.',
    path: ['targetSessionId'],
  });
