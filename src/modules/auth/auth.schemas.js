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

/**
 * Normalize a human-readable student recovery code by trimming, uppercasing,
 * and removing spaces and hyphens before format validation or SHA-256 hashing.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeRecoveryCode(raw) {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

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

export const studentSetupSchema = studentLoginCredentialsSchema.extend({
  password: z.string().min(8, 'Use 8 to 15 characters.').max(15, 'Use 8 to 15 characters.'),
  setupCode: z
    .string()
    .trim()
    .transform(normalizeRecoveryCode)
    .refine((v) => /^[A-HJ-NP-Z2-9]{8}$/.test(v), 'Enter your 8-character recovery code.'),
});

export const studentLoginSchema = z.union([studentLoginCredentialsSchema, studentSetupSchema]);

export const issueStudentSetupSchema = z
  .object({
    identityVerified: z.literal(true),
  })
  .strict();

export const sendStudentSetupWhatsAppSchema = z
  .object({
    parentProfileId: uuidSchema,
    identityVerified: z.literal(true),
  })
  .strict();

export const resetStudentPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, 'Password must be 8 to 15 characters.')
      .max(15, 'Password must be 8 to 15 characters.')
      .optional(),
    resetToDob: z.boolean().optional(),
  })
  .refine((val) => val.resetToDob === true || typeof val.password === 'string', {
    message: 'Provide a password of 8 to 15 characters or select reset to date of birth.',
    path: ['password'],
  });

export const changeStudentPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
    newPassword: z
      .string()
      .min(8, 'New password must be 8 to 15 characters.')
      .max(15, 'New password must be 8 to 15 characters.'),
  })
  .strict()
  .refine((val) => val.currentPassword !== val.newPassword, {
    message: 'New password must be different from your current password.',
    path: ['newPassword'],
  });
