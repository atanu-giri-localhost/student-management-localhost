import { describe, expect, it } from 'vitest';
import {
  toAdminAdmissionQueryDto,
  toPublicAdmissionQueryReceiptDto,
} from '@/modules/admission-queries/admission-queries.dto';
import { assertCanManageAdmissionQueries } from '@/modules/admission-queries/admission-queries.permissions';
import {
  createAdmissionQuerySchema,
  ENQUIRY_SUCCESS_PHONE_WINDOW_SECONDS,
  generateReferenceCode,
  OTP_EXPIRY_MINUTES,
  OTP_IP_HOURLY_MAX,
  OTP_IP_HOURLY_WINDOW_SECONDS,
  OTP_MAX_ATTEMPTS,
  OTP_PHONE_HOURLY_MAX,
  OTP_PHONE_HOURLY_WINDOW_SECONDS,
  OTP_RESEND_COOLDOWN_SECONDS,
  requestAdmissionQueryOtpSchema,
  updateAdmissionQuerySchema,
} from '@/modules/admission-queries/admission-queries.schemas';
import { hashRateLimitKey } from '@/modules/admission-queries/admission-queries.service';

const VALID_CHALLENGE_ID = '30000000-0000-4000-8000-000000000001';

const VALID_CREATE_PAYLOAD = {
  parentName: 'Ramesh Sharma',
  studentName: 'Aarav Sharma',
  targetClass: 'Class VIII',
  programType: 'COACHING_AND_MESS',
  phone: '9876543210',
  message: 'Looking for morning batch details.',
  challengeId: VALID_CHALLENGE_ID,
  otp: '482913',
};

const TEST_HMAC_SECRET = 'unit_test_hmac_session_secret_32chars';

describe('Admission Queries Unit Tests', () => {
  describe('Zod schemas', () => {
    it('accepts valid create input and normalizes Indian mobile numbers', () => {
      for (const rawPhone of ['9876543210', '98765 43210', '+919876543210', '+91 98765-43210']) {
        const parsed = createAdmissionQuerySchema.safeParse({
          ...VALID_CREATE_PAYLOAD,
          phone: rawPhone,
        });
        expect(parsed.success, `phone=${rawPhone}`).toBe(true);
        expect(parsed.data.phone).toBe('+919876543210');
      }
    });

    it('rejects invalid Indian mobile numbers', () => {
      for (const badPhone of ['5876543210', '98765', '98765432101', '+14155551234', 'abcdefghij', '']) {
        const parsed = createAdmissionQuerySchema.safeParse({
          ...VALID_CREATE_PAYLOAD,
          phone: badPhone,
        });
        expect(parsed.success, `badPhone=${badPhone}`).toBe(false);
      }
    });

    it('rejects unknown keys via .strict() on create and update schemas', () => {
      const createRes = createAdmissionQuerySchema.safeParse({
        ...VALID_CREATE_PAYLOAD,
        extraField: 'unexpected',
      });
      expect(createRes.success).toBe(false);

      const updateRes = updateAdmissionQuerySchema.safeParse({
        status: 'CONTACTED',
        ipHash: 'should-not-pass',
      });
      expect(updateRes.success).toBe(false);
    });

    it('transforms blank, whitespace-only, null, or omitted message to null', () => {
      for (const msg of ['', '   ', null, undefined]) {
        const payload = { ...VALID_CREATE_PAYLOAD };
        if (msg === undefined) {
          delete payload.message;
        } else {
          payload.message = msg;
        }
        const parsed = createAdmissionQuerySchema.safeParse(payload);
        expect(parsed.success).toBe(true);
        expect(parsed.data.message).toBeNull();
      }
    });

    it('requires at least one field in updateAdmissionQuerySchema', () => {
      expect(updateAdmissionQuerySchema.safeParse({}).success).toBe(false);

      const statusOnly = updateAdmissionQuerySchema.safeParse({ status: 'CONTACTED' });
      expect(statusOnly.success).toBe(true);
      expect(statusOnly.data).toEqual({ status: 'CONTACTED' });

      const notesOnly = updateAdmissionQuerySchema.safeParse({ adminNotes: '   ' });
      expect(notesOnly.success).toBe(true);
      expect(notesOnly.data).toEqual({ adminNotes: null });
    });

    it('rejects invalid targetClass, programType, and status values', () => {
      expect(
        createAdmissionQuerySchema.safeParse({
          ...VALID_CREATE_PAYLOAD,
          targetClass: 'Class XII',
        }).success
      ).toBe(false);

      expect(
        createAdmissionQuerySchema.safeParse({
          ...VALID_CREATE_PAYLOAD,
          programType: 'HOSTEL_ONLY',
        }).success
      ).toBe(false);

      expect(updateAdmissionQuerySchema.safeParse({ status: 'ARCHIVED' }).success).toBe(false);
    });

    it('validates requestAdmissionQueryOtpSchema with normalized Indian phones and .strict()', () => {
      for (const rawPhone of ['9876543210', '98765 43210', '+919876543210', '+91 98765-43210']) {
        const parsed = requestAdmissionQueryOtpSchema.safeParse({ phone: rawPhone });
        expect(parsed.success, `phone=${rawPhone}`).toBe(true);
        expect(parsed.data.phone).toBe('+919876543210');
      }

      const withHoneypot = requestAdmissionQueryOtpSchema.safeParse({
        phone: '9876543210',
        website: 'https://spam.example',
      });
      expect(withHoneypot.success).toBe(true);
      expect(withHoneypot.data.website).toBe('https://spam.example');

      for (const badPhone of ['5876543210', '98765', '98765432101', '+14155551234', 'abcdefghij', '']) {
        const parsed = requestAdmissionQueryOtpSchema.safeParse({ phone: badPhone });
        expect(parsed.success, `badPhone=${badPhone}`).toBe(false);
      }

      expect(
        requestAdmissionQueryOtpSchema.safeParse({
          phone: '9876543210',
          extraField: 'unexpected',
        }).success
      ).toBe(false);
    });

    it('requires a valid UUID challengeId and 6-digit numeric otp on createAdmissionQuerySchema', () => {
      const missingChallenge = { ...VALID_CREATE_PAYLOAD };
      delete missingChallenge.challengeId;
      expect(createAdmissionQuerySchema.safeParse(missingChallenge).success).toBe(false);

      expect(
        createAdmissionQuerySchema.safeParse({
          ...VALID_CREATE_PAYLOAD,
          challengeId: 'not-a-uuid',
        }).success
      ).toBe(false);

      const missingOtp = { ...VALID_CREATE_PAYLOAD };
      delete missingOtp.otp;
      expect(createAdmissionQuerySchema.safeParse(missingOtp).success).toBe(false);

      for (const badOtp of ['', '12345', '1234567', '12ab56', '12 345']) {
        expect(
          createAdmissionQuerySchema.safeParse({
            ...VALID_CREATE_PAYLOAD,
            otp: badOtp,
          }).success,
          `badOtp=${badOtp}`
        ).toBe(false);
      }

      const trimmedOtp = createAdmissionQuerySchema.safeParse({
        ...VALID_CREATE_PAYLOAD,
        otp: ' 482913 ',
      });
      expect(trimmedOtp.success).toBe(true);
      expect(trimmedOtp.data.otp).toBe('482913');
    });

    it('exports expected admission enquiry OTP and rate-limit constants', () => {
      expect(OTP_RESEND_COOLDOWN_SECONDS).toBe(60);
      expect(OTP_PHONE_HOURLY_MAX).toBe(3);
      expect(OTP_PHONE_HOURLY_WINDOW_SECONDS).toBe(3600);
      expect(OTP_IP_HOURLY_MAX).toBe(5);
      expect(OTP_IP_HOURLY_WINDOW_SECONDS).toBe(3600);
      expect(OTP_MAX_ATTEMPTS).toBe(5);
      expect(OTP_EXPIRY_MINUTES).toBe(5);
      expect(ENQUIRY_SUCCESS_PHONE_WINDOW_SECONDS).toBe(3600);
    });
  });

  describe('generateReferenceCode', () => {
    it('generates codes matching ENQ-YYYYMMDD-XXXXXX with unambiguous alphabet', () => {
      const fixedDate = new Date('2026-12-23T12:00:00Z');
      const pattern = /^ENQ-\d{8}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

      const codes = new Set();
      for (let i = 0; i < 20; i += 1) {
        const code = generateReferenceCode(fixedDate);
        expect(code).toMatch(pattern);
        expect(code.startsWith('ENQ-20261223-')).toBe(true);
        codes.add(code);
      }
      expect(codes.size).toBeGreaterThan(15);
    });
  });

  describe('DTO mappers', () => {
    it('toPublicAdmissionQueryReceiptDto returns only referenceCode, status, and receivedAt', () => {
      const dto = toPublicAdmissionQueryReceiptDto({
        id: '31000000-0000-4000-8000-000000000001',
        reference_code: 'ENQ-20261223-ABC234',
        parent_name: 'Ramesh Sharma',
        student_name: 'Aarav Sharma',
        phone_normalized: '+919876543210',
        status: 'NEW',
        admin_notes: 'Internal note',
        ip_hash: 'a'.repeat(64),
        created_at: '2026-12-23T12:00:00.000Z',
      });

      expect(Object.keys(dto).sort()).toEqual(['receivedAt', 'referenceCode', 'status']);
      expect(dto).toEqual({
        referenceCode: 'ENQ-20261223-ABC234',
        status: 'NEW',
        receivedAt: '2026-12-23T12:00:00.000Z',
      });
    });

    it('toAdminAdmissionQueryDto explicitly omits ip_hash and ipHash', () => {
      const dto = toAdminAdmissionQueryDto({
        id: '31000000-0000-4000-8000-000000000001',
        reference_code: 'ENQ-20261223-ABC234',
        parent_name: 'Ramesh Sharma',
        student_name: 'Aarav Sharma',
        target_class: 'Class VIII',
        program_type: 'COACHING_AND_MESS',
        phone_normalized: '+919876543210',
        message: 'Batch timing?',
        status: 'NEW',
        admin_notes: 'Call back tomorrow',
        handled_by_user_id: '11000000-0000-4000-8000-000000000001',
        ip_hash: 'b'.repeat(64),
        ipHash: 'c'.repeat(64),
        created_at: '2026-12-23T12:00:00.000Z',
        updated_at: '2026-12-23T12:05:00.000Z',
      });

      expect('ip_hash' in dto).toBe(false);
      expect('ipHash' in dto).toBe(false);
      expect(dto).toEqual({
        id: '31000000-0000-4000-8000-000000000001',
        referenceCode: 'ENQ-20261223-ABC234',
        parentName: 'Ramesh Sharma',
        studentName: 'Aarav Sharma',
        targetClass: 'Class VIII',
        programType: 'COACHING_AND_MESS',
        phoneNormalized: '+919876543210',
        message: 'Batch timing?',
        status: 'NEW',
        adminNotes: 'Call back tomorrow',
        handledByUserId: '11000000-0000-4000-8000-000000000001',
        createdAt: '2026-12-23T12:00:00.000Z',
        updatedAt: '2026-12-23T12:05:00.000Z',
      });
    });
  });

  describe('hashRateLimitKey', () => {
    it('produces deterministic domain-separated 64-char lowercase hex digests', async () => {
      const ipDigest1 = await hashRateLimitKey(TEST_HMAC_SECRET, 'adm-ip:', '203.0.113.5');
      const ipDigest2 = await hashRateLimitKey(TEST_HMAC_SECRET, 'adm-ip:', '203.0.113.5');
      const phoneDigest = await hashRateLimitKey(TEST_HMAC_SECRET, 'adm-phone:', '203.0.113.5');

      expect(ipDigest1).toMatch(/^[0-9a-f]{64}$/);
      expect(ipDigest1).toBe(ipDigest2);
      expect(phoneDigest).toMatch(/^[0-9a-f]{64}$/);
      expect(phoneDigest).not.toBe(ipDigest1);
    });
  });

  describe('assertCanManageAdmissionQueries', () => {
    it('allows SUPER_ADMIN and denies all other roles with 403', async () => {
      expect(
        assertCanManageAdmissionQueries(
          { activeRole: 'SUPER_ADMIN', assignedRoles: ['SUPER_ADMIN'], roles: ['SUPER_ADMIN'] },
          'req_sa'
        )
      ).toBeNull();

      for (const role of ['COACHING_ADMIN', 'TEACHER', 'PARENT', 'STUDENT']) {
        const res = assertCanManageAdmissionQueries(
          { activeRole: role, assignedRoles: [role], roles: [role] },
          `req_${role.toLowerCase()}`
        );
        expect(res, `role=${role}`).not.toBeNull();
        expect(res.status, `role=${role}`).toBe(403);
        expect(await res.json()).toMatchObject({
          error: { code: 'FORBIDDEN' },
        });
      }
    });
  });
});
