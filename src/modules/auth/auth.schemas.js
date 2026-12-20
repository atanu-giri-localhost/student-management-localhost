import { z } from 'zod';
import { e164PhoneSchema, uuidSchema } from '@/lib/validation/common';

export const portalKeyEnum = z.enum(['super_admin', 'admin', 'teacher', 'parent', 'student']);

export const otpRequestSchema = z.object({
  phone: e164PhoneSchema,
  portal: portalKeyEnum.optional().nullable(),
});

export const otpVerifySchema = z.object({
  phone: e164PhoneSchema,
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit numeric code.'),
  portal: portalKeyEnum.optional().nullable(),
});

export const switchPortalSchema = z.object({
  portal: portalKeyEnum,
});

export const sessionRevokeSchema = z.object({
  userId: uuidSchema,
});

const studentLoginCredentialsSchema = z.strictObject({
  classId: uuidSchema,
  rollNumber: z
    .string()
    .trim()
    .min(1, 'Roll number is required.')
    .max(50, 'Roll number is too long.'),
  password: z
    .string()
    .min(1, 'Password is required.')
    .max(128, 'Password is too long.'),
});

const studentSetupSchema = studentLoginCredentialsSchema.extend({
  password: z.string().min(12, 'Use at least 12 characters.').max(128),
  setupCode: z.string().trim().regex(/^[A-Za-z0-9_-]{43}$/, 'Enter your setup code.'),
});

export const studentLoginSchema = z.union([studentLoginCredentialsSchema, studentSetupSchema]);

export const issueStudentSetupSchema = z.object({
  identityVerified: z.literal(true),
}).strict();

export const resetStudentPasswordSchema = z.object({
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters.')
    .max(128, 'Password must be at most 128 characters.')
    .optional(),
  resetToDob: z.boolean().optional(),
});

export const changeStudentPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
    newPassword: z.string().min(12, 'New password must be at least 12 characters.').max(128),
  })
  .strict()
  .refine((val) => val.currentPassword !== val.newPassword, {
    message: 'New password must be different from your current password.',
    path: ['newPassword'],
  });
