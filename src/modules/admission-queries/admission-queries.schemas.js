import { z } from 'zod';
import { todayIsoDate } from '@/lib/dates/format';
import { uuidSchema } from '@/lib/validation/common';

export const ADMISSION_QUERY_STATUSES = ['NEW', 'CONTACTED', 'ADMITTED', 'CLOSED'];
export const ADMISSION_PROGRAM_TYPES = ['COACHING_AND_MESS', 'COACHING_ONLY'];
export const TARGET_CLASS_OPTIONS = [
  'Class V',
  'Class VI',
  'Class VII',
  'Class VIII',
  'Class IX',
  'Class X',
];

export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_PHONE_HOURLY_MAX = 3;
export const OTP_PHONE_HOURLY_WINDOW_SECONDS = 3600;
export const OTP_IP_HOURLY_MAX = 5;
export const OTP_IP_HOURLY_WINDOW_SECONDS = 3600;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_EXPIRY_MINUTES = 5;
export const ENQUIRY_SUCCESS_PHONE_WINDOW_SECONDS = 3600;
export const MAX_OTP_REQUEST_BODY_BYTES = 2048;
export const MAX_BODY_BYTES = 8192;

const INDIAN_LOCAL_10_PATTERN = /^[6-9]\d{9}$/;
const INDIAN_E164_PATTERN = /^\+91[6-9]\d{9}$/;
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (exact divisor of 256)

function emptyToUndefined(value) {
  if (value === '' || value === null) return undefined;
  return value;
}

/**
 * Validate and normalize an Indian mobile number (`XXXXXXXXXX` or `+91XXXXXXXXXX`)
 * into strict E.164 format (`+91XXXXXXXXXX`) after stripping spaces and hyphens.
 */
const indianMobilePhoneSchema = z
  .string()
  .trim()
  .max(24, 'Mobile number is too long.')
  .transform((value, ctx) => {
    const stripped = value.replace(/[\s-]/g, '');
    if (INDIAN_LOCAL_10_PATTERN.test(stripped)) {
      return `+91${stripped}`;
    }
    if (INDIAN_E164_PATTERN.test(stripped)) {
      return stripped;
    }
    ctx.addIssue({
      code: 'custom',
      message: 'Please enter a valid 10-digit Indian mobile number.',
    });
    return z.NEVER;
  });

export const admissionQueryIdSchema = uuidSchema;

export const requestAdmissionQueryOtpSchema = z
  .object({
    phone: indianMobilePhoneSchema,
    website: z.string().max(200, 'Invalid form submission.').optional(),
  })
  .strict();

export const createAdmissionQuerySchema = z
  .object({
    parentName: z
      .string()
      .trim()
      .min(2, 'Parent / guardian name must be at least 2 characters.')
      .max(120, 'Parent / guardian name must be at most 120 characters.'),
    studentName: z
      .string()
      .trim()
      .min(2, 'Student name must be at least 2 characters.')
      .max(120, 'Student name must be at most 120 characters.'),
    targetClass: z.enum(TARGET_CLASS_OPTIONS, {
      message: 'Please select a valid class (Class V–X).',
    }),
    programType: z.enum(ADMISSION_PROGRAM_TYPES, {
      message: 'Please select a valid programme option.',
    }),
    phone: indianMobilePhoneSchema,
    message: z
      .string()
      .trim()
      .max(1000, 'Message must be at most 1000 characters.')
      .nullable()
      .optional()
      .transform((value) => (value === undefined || value === null || value === '' ? null : value)),
    website: z.string().max(200, 'Invalid form submission.').optional(),
    challengeId: uuidSchema,
    otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP sent to your WhatsApp.'),
  })
  .strict();

export const listAdmissionQueriesQuerySchema = z.object({
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(10_000).default(1)),
  pageSize: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).default(20)),
  search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(ADMISSION_QUERY_STATUSES).optional()),
});

export const updateAdmissionQuerySchema = z
  .object({
    status: z.enum(ADMISSION_QUERY_STATUSES).optional(),
    adminNotes: z
      .string()
      .trim()
      .max(1000, 'Admin notes must be at most 1000 characters.')
      .nullable()
      .optional()
      .transform((value) => {
        if (value === undefined) return undefined;
        return value === null || value === '' ? null : value;
      }),
  })
  .strict()
  .refine((value) => value.status !== undefined || value.adminNotes !== undefined, {
    message: 'At least one of status or adminNotes must be provided.',
  });

/**
 * Generate a collision-resistant, human-readable enquiry reference code (`ENQ-YYYYMMDD-XXXXXX`)
 * using Web Crypto random bytes and a 32-character unambiguous alphabet (zero modulo bias).
 *
 * @param {Date} [nowDate]
 * @returns {string}
 */
export function generateReferenceCode(nowDate = new Date()) {
  const datePart = todayIsoDate({ nowDate }).replace(/-/g, '');
  const randomBytes = new Uint8Array(6);
  crypto.getRandomValues(randomBytes);
  let suffix = '';
  for (let i = 0; i < randomBytes.length; i += 1) {
    suffix += REFERENCE_ALPHABET[randomBytes[i] % REFERENCE_ALPHABET.length];
  }
  return `ENQ-${datePart}-${suffix}`;
}
