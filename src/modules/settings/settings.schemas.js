import { z } from 'zod';
import { nonEmptyTrimmedString } from '@/lib/validation/common';

function normalizeOptionalText(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

const optionalNullableString = (maxLength, label) =>
  z.preprocess(
    normalizeOptionalText,
    z
      .string()
      .max(maxLength, `${label} must be at most ${maxLength} characters.`)
      .nullable()
      .optional()
  );

const optionalNullableEmail = z.preprocess(
  normalizeOptionalText,
  z
    .string()
    .email('Support email must be a valid email address.')
    .max(160, 'Support email must be at most 160 characters.')
    .nullable()
    .optional()
);

const SUPPORT_PHONE_PATTERN = /^[+\d][\d\s\-()]{5,24}$/;

const optionalNullablePhone = z.preprocess(
  normalizeOptionalText,
  z
    .string()
    .regex(SUPPORT_PHONE_PATTERN, 'Support phone must be a valid phone number.')
    .max(32, 'Support phone must be at most 32 characters.')
    .nullable()
    .optional()
);

/**
 * Payload schema for `PATCH /api/v1/admin/settings` (`SUPER_ADMIN` only).
 */
export const updateInstituteSettingsSchema = z
  .object({
    instituteName: nonEmptyTrimmedString(160, 'Institute name')
      .min(2, 'Institute name must be at least 2 characters.')
      .optional(),
    tagline: optionalNullableString(240, 'Tagline'),
    defaultDueDayOfMonth: z.coerce
      .number()
      .int('Default due day must be a whole number.')
      .min(1, 'Default due day must be between 1 and 28.')
      .max(28, 'Default due day must be between 1 and 28.')
      .optional(),
    supportPhone: optionalNullablePhone,
    supportEmail: optionalNullableEmail,
    address: optionalNullableString(500, 'Address'),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one settings field must be provided for update.',
  });
