import { describe, expect, it } from 'vitest';
import { resolveNoticeReadScope } from '@/modules/notices/notices.permissions';
import {
  createNoticeSchema,
  updateNoticeSchema,
} from '@/modules/notices/notices.schemas';

describe('Notices unit tests', () => {
  describe('Zod validation', () => {
    it('defaults status to DRAFT, audience to ALL, category to GENERAL, isPinned to false and enforces .strict()', () => {
      const parsed = createNoticeSchema.parse({
        title: 'Winter Timing Update',
        body: 'Classes start at 8:00 AM from Monday.',
      });
      expect(parsed).toEqual({
        title: 'Winter Timing Update',
        body: 'Classes start at 8:00 AM from Monday.',
        category: 'GENERAL',
        audience: 'ALL',
        isPinned: false,
        status: 'DRAFT',
      });

      const withUnknown = createNoticeSchema.safeParse({
        title: 'Test Notice',
        body: 'Valid notice body text.',
        publishedAt: '2026-12-23T00:00:00.000Z',
      });
      expect(withUnknown.success).toBe(false);
    });

    it('requires at least one field in updateNoticeSchema and rejects unknown fields', () => {
      expect(updateNoticeSchema.safeParse({}).success).toBe(false);
      expect(
        updateNoticeSchema.safeParse({
          title: 'Valid Update',
          createdByUserId: '11000000-0000-4000-8000-000000000001',
        }).success
      ).toBe(false);

      const emptyExpiry = updateNoticeSchema.parse({ expiresAt: '   ' });
      expect(emptyExpiry).toEqual({ expiresAt: null });
    });

    it('rejects invalid category, audience, status, and expiresAt values', () => {
      expect(
        createNoticeSchema.safeParse({
          title: 'Bad Category',
          body: 'Valid body text.',
          category: 'BILLING',
        }).success
      ).toBe(false);

      expect(
        createNoticeSchema.safeParse({
          title: 'Bad Audience',
          body: 'Valid body text.',
          audience: 'PUBLIC',
        }).success
      ).toBe(false);

      expect(
        createNoticeSchema.safeParse({
          title: 'Bad Status',
          body: 'Valid body text.',
          status: 'DELETED',
        }).success
      ).toBe(false);

      expect(
        createNoticeSchema.safeParse({
          title: 'Bad Expiry',
          body: 'Valid body text.',
          expiresAt: '23-12-2026',
        }).success
      ).toBe(false);

      expect(
        updateNoticeSchema.safeParse({
          expiresAt: 'not-a-date',
        }).success
      ).toBe(false);
    });
  });

  describe('resolveNoticeReadScope', () => {
    it('grants admin mode to SUPER_ADMIN and COACHING_ADMIN', () => {
      for (const role of ['SUPER_ADMIN', 'COACHING_ADMIN']) {
        expect(resolveNoticeReadScope({ activeRole: role, roles: [role] })).toEqual({
          allowed: true,
          isAdmin: true,
          allowedAudiences: null,
          excludeFeeCategory: false,
        });
      }
    });

    it('scopes STUDENT, PARENT, and TEACHER strictly and excludes FEE category for STUDENT', () => {
      expect(resolveNoticeReadScope({ activeRole: 'STUDENT', roles: ['STUDENT'] })).toEqual({
        allowed: true,
        isAdmin: false,
        allowedAudiences: ['ALL', 'STUDENTS'],
        excludeFeeCategory: true,
      });

      expect(resolveNoticeReadScope({ activeRole: 'PARENT', roles: ['PARENT'] })).toEqual({
        allowed: true,
        isAdmin: false,
        allowedAudiences: ['ALL', 'PARENTS'],
        excludeFeeCategory: false,
      });

      expect(resolveNoticeReadScope({ activeRole: 'TEACHER', roles: ['TEACHER'] })).toEqual({
        allowed: true,
        isAdmin: false,
        allowedAudiences: ['ALL', 'TEACHERS'],
        excludeFeeCategory: false,
      });
    });

    it('honors session.activeRole and fails closed for tampered or unknown roles', () => {
      expect(
        resolveNoticeReadScope({
          activeRole: 'STUDENT',
          assignedRoles: ['SUPER_ADMIN', 'STUDENT'],
          roles: ['SUPER_ADMIN', 'STUDENT'],
        })
      ).toEqual({
        allowed: true,
        isAdmin: false,
        allowedAudiences: ['ALL', 'STUDENTS'],
        excludeFeeCategory: true,
      });

      expect(
        resolveNoticeReadScope({
          activeRole: 'SUPER_ADMIN',
          assignedRoles: ['STUDENT'],
          roles: ['SUPER_ADMIN', 'STUDENT'],
        })
      ).toEqual({ allowed: false });

      expect(resolveNoticeReadScope({ activeRole: null, roles: [] })).toEqual({
        allowed: false,
      });
    });
  });
});
