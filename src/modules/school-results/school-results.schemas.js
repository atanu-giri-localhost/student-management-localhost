import { z } from 'zod';
import { isoDateSchema, paginationSchema, uuidSchema } from '@/lib/validation/common';

export const SCHOOL_RESULT_TERM_TYPES = Object.freeze([
  'UNIT_TEST',
  'HALF_YEARLY',
  'FINAL',
  'PRE_BOARD',
  'BOARD',
  'OTHER',
]);

export const MAX_SCHOOL_RESULT_SUBJECTS = 20;

export const schoolResultIdSchema = uuidSchema;

function emptyStringToNull(value) {
  return value === '' ? null : value;
}

const optionalSchoolNameSchema = z
  .string()
  .trim()
  .max(160, 'School name must be at most 160 characters.')
  .transform(emptyStringToNull)
  .nullable()
  .optional();

const examNameSchema = z
  .string()
  .trim()
  .min(2, 'Exam name must be at least 2 characters.')
  .max(120, 'Exam name must be at most 120 characters.');

const optionalGradeLabelSchema = z
  .string()
  .trim()
  .max(20, 'Grade label must be at most 20 characters.')
  .transform(emptyStringToNull)
  .nullable()
  .optional();

const optionalResultRemarksSchema = z
  .string()
  .trim()
  .max(500, 'Remarks must be at most 500 characters.')
  .transform(emptyStringToNull)
  .nullable()
  .optional();

const optionalSubjectRemarksSchema = z
  .string()
  .trim()
  .max(200, 'Subject remarks must be at most 200 characters.')
  .transform(emptyStringToNull)
  .nullable()
  .optional();

export const schoolResultSubjectSchema = z
  .object({
    subjectName: z
      .string()
      .trim()
      .min(1, 'Subject name is required.')
      .max(80, 'Subject name must be at most 80 characters.'),
    isAbsent: z.boolean().optional().default(false),
    marksObtained: z.coerce
      .number()
      .finite()
      .min(0, 'Marks obtained cannot be negative.')
      .nullable()
      .optional(),
    maxMarks: z.coerce.number().finite().positive('Max marks must be greater than 0.'),
    remarks: optionalSubjectRemarksSchema,
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.isAbsent === true) {
      if (val.marksObtained !== null && val.marksObtained !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'Marks obtained must be null when the student is marked absent.',
          path: ['marksObtained'],
        });
      }
      return;
    }

    if (val.marksObtained === null || val.marksObtained === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Marks obtained is required when the student is present.',
        path: ['marksObtained'],
      });
      return;
    }

    if (val.marksObtained > val.maxMarks) {
      ctx.addIssue({
        code: 'custom',
        message: 'Marks obtained cannot exceed max marks.',
        path: ['marksObtained'],
      });
    }
  });

function validateUniqueSubjectNames(subjects, ctx) {
  if (!Array.isArray(subjects)) {
    return;
  }
  const seen = new Set();
  subjects.forEach((subject, index) => {
    const key = String(subject?.subjectName ?? '').trim().toLowerCase();
    if (!key) {
      return;
    }
    if (seen.has(key)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Duplicate subject name in school result.',
        path: ['subjects', index, 'subjectName'],
      });
      return;
    }
    seen.add(key);
  });
}

export const listSchoolResultsQuerySchema = paginationSchema.extend({
  academicSessionId: uuidSchema.optional(),
  classId: uuidSchema.optional(),
  studentId: uuidSchema.optional(),
  termType: z.enum(SCHOOL_RESULT_TERM_TYPES).optional(),
  search: z.string().trim().max(100, 'Search term must be at most 100 characters.').optional(),
});

export const createSchoolResultSchema = z
  .object({
    academicSessionId: uuidSchema,
    classId: uuidSchema,
    studentId: uuidSchema,
    schoolName: optionalSchoolNameSchema,
    examName: examNameSchema,
    termType: z.enum(SCHOOL_RESULT_TERM_TYPES),
    examDate: isoDateSchema.nullable().optional(),
    gradeLabel: optionalGradeLabelSchema,
    remarks: optionalResultRemarksSchema,
    subjects: z
      .array(schoolResultSubjectSchema)
      .min(1, 'At least one subject is required.')
      .max(MAX_SCHOOL_RESULT_SUBJECTS, `At most ${MAX_SCHOOL_RESULT_SUBJECTS} subjects are allowed.`),
  })
  .strict()
  .superRefine((val, ctx) => {
    validateUniqueSubjectNames(val.subjects, ctx);
  });

export const updateSchoolResultSchema = z
  .object({
    schoolName: optionalSchoolNameSchema,
    examName: examNameSchema.optional(),
    termType: z.enum(SCHOOL_RESULT_TERM_TYPES).optional(),
    examDate: isoDateSchema.nullable().optional(),
    gradeLabel: optionalGradeLabelSchema,
    remarks: optionalResultRemarksSchema,
    subjects: z
      .array(schoolResultSubjectSchema)
      .min(1, 'At least one subject is required.')
      .max(MAX_SCHOOL_RESULT_SUBJECTS, `At most ${MAX_SCHOOL_RESULT_SUBJECTS} subjects are allowed.`)
      .optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided for update.',
  })
  .superRefine((val, ctx) => {
    validateUniqueSubjectNames(val.subjects, ctx);
  });
