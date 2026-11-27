import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNavItemsForRole } from '@/components/layout/nav-config';
import { requireRole } from '@/lib/auth/session';
import { ApiClientError, apiFetch } from '@/lib/http/api-client';
import {
  CANONICAL_ROLE_ORDER,
  PORTALS,
  getAvailablePortalsForRoles,
  getDashboardPathForRole,
  getDashboardPathForRoles,
  getPortalByKey,
  getPortalKeyForRole,
  hasAnyRole,
  hasAssignedRole,
  resolveRoleForPortal,
  sortRolesCanonically,
} from '@/lib/portals';

function collectPageFiles(rootDir) {
  const results = [];
  if (!fs.existsSync(rootDir)) return results;
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectPageFiles(fullPath));
    } else if (entry.isFile() && entry.name === 'page.jsx') {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Phase B10 Portal & Navigation Stabilization', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolves portal keys, role dashboard paths, and role guards', () => {
    expect(getPortalByKey('student')?.key).toBe('student');
    expect(getPortalByKey('unknown')).toBeNull();
    expect(getPortalByKey(null)).toBeNull();

    expect(getDashboardPathForRoles(['SUPER_ADMIN'])).toBe('/admin/dashboard');
    expect(getDashboardPathForRoles(['COACHING_ADMIN'])).toBe('/admin/dashboard');
    expect(getDashboardPathForRoles(['TEACHER'])).toBe('/teacher/dashboard');
    expect(getDashboardPathForRoles(['STUDENT'])).toBe('/student/dashboard');
    expect(getDashboardPathForRoles(['PARENT'])).toBe('/parent/dashboard');
    expect(getDashboardPathForRoles([])).toBe('/dashboard');

    expect(hasAnyRole({ roles: ['TEACHER'] }, ['TEACHER', 'SUPER_ADMIN'])).toBe(true);
    expect(hasAnyRole({ roles: ['STUDENT'] }, ['SUPER_ADMIN', 'COACHING_ADMIN'])).toBe(false);
    expect(hasAnyRole(null, ['STUDENT'])).toBe(false);
  });

  it('sortRolesCanonically deduplicates, filters invalid entries, and sorts deterministically', () => {
    expect(sortRolesCanonically(null)).toEqual([]);
    expect(sortRolesCanonically(undefined)).toEqual([]);
    expect(sortRolesCanonically([])).toEqual([]);

    expect(
      sortRolesCanonically(['STUDENT', 'TEACHER', 'SUPER_ADMIN', 'STUDENT', 'PARENT', 'COACHING_ADMIN', '', null])
    ).toEqual(CANONICAL_ROLE_ORDER);

    expect(sortRolesCanonically(['ZEBRA_ROLE', 'STUDENT', 'ALPHA_ROLE', 'SUPER_ADMIN'])).toEqual([
      'SUPER_ADMIN',
      'STUDENT',
      'ALPHA_ROLE',
      'ZEBRA_ROLE',
    ]);
  });

  it('resolveRoleForPortal handles all 5 portals, admin precedence, and ineligible portals', () => {
    const allRoles = ['SUPER_ADMIN', 'COACHING_ADMIN', 'TEACHER', 'PARENT', 'STUDENT'];

    expect(resolveRoleForPortal('super_admin', allRoles)).toBe('SUPER_ADMIN');
    expect(resolveRoleForPortal('admin', allRoles)).toBe('COACHING_ADMIN');
    expect(resolveRoleForPortal('teacher', allRoles)).toBe('TEACHER');
    expect(resolveRoleForPortal('parent', allRoles)).toBe('PARENT');
    expect(resolveRoleForPortal('student', allRoles)).toBe('STUDENT');

    // admin portal falls back to SUPER_ADMIN only when COACHING_ADMIN is absent
    expect(resolveRoleForPortal('admin', ['SUPER_ADMIN', 'STUDENT'])).toBe('SUPER_ADMIN');
    expect(resolveRoleForPortal('admin', ['COACHING_ADMIN', 'SUPER_ADMIN'])).toBe('COACHING_ADMIN');
    expect(resolveRoleForPortal('super_admin', ['COACHING_ADMIN'])).toBeNull();

    // Ineligible portals & invalid inputs return null
    expect(resolveRoleForPortal('admin', ['STUDENT'])).toBeNull();
    expect(resolveRoleForPortal('super_admin', ['STUDENT'])).toBeNull();
    expect(resolveRoleForPortal('teacher', ['STUDENT', 'PARENT'])).toBeNull();
    expect(resolveRoleForPortal('parent', ['TEACHER'])).toBeNull();
    expect(resolveRoleForPortal('student', ['PARENT'])).toBeNull();
    expect(resolveRoleForPortal('unknown', allRoles)).toBeNull();
    expect(resolveRoleForPortal(null, allRoles)).toBeNull();
    expect(resolveRoleForPortal('student', null)).toBeNull();
  });

  it('getPortalKeyForRole, getDashboardPathForRole, getAvailablePortalsForRoles, and hasAssignedRole work accurately', () => {
    expect(getPortalKeyForRole('SUPER_ADMIN')).toBe('super_admin');
    expect(getPortalKeyForRole('COACHING_ADMIN')).toBe('admin');
    expect(getPortalKeyForRole('TEACHER')).toBe('teacher');
    expect(getPortalKeyForRole('PARENT')).toBe('parent');
    expect(getPortalKeyForRole('STUDENT')).toBe('student');
    expect(getPortalKeyForRole('UNKNOWN')).toBeNull();
    expect(getPortalKeyForRole(null)).toBeNull();

    expect(getDashboardPathForRole('SUPER_ADMIN')).toBe('/admin/dashboard');
    expect(getDashboardPathForRole('COACHING_ADMIN')).toBe('/admin/dashboard');
    expect(getDashboardPathForRole('TEACHER')).toBe('/teacher/dashboard');
    expect(getDashboardPathForRole('PARENT')).toBe('/parent/dashboard');
    expect(getDashboardPathForRole('STUDENT')).toBe('/student/dashboard');
    expect(getDashboardPathForRole('UNKNOWN')).toBe('/dashboard');
    expect(getDashboardPathForRole(null)).toBe('/dashboard');

    expect(getAvailablePortalsForRoles([])).toEqual([]);
    expect(getAvailablePortalsForRoles(null)).toEqual([]);
    expect(getAvailablePortalsForRoles(['SUPER_ADMIN']).map((p) => p.key)).toEqual(['super_admin']);
    expect(getAvailablePortalsForRoles(['COACHING_ADMIN']).map((p) => p.key)).toEqual(['admin']);
    expect(getAvailablePortalsForRoles(['SUPER_ADMIN', 'STUDENT']).map((p) => p.key)).toEqual([
      'super_admin',
      'student',
    ]);
    expect(
      getAvailablePortalsForRoles(['SUPER_ADMIN', 'COACHING_ADMIN', 'TEACHER', 'PARENT', 'STUDENT']).map(
        (p) => p.key
      )
    ).toEqual(PORTALS.map((p) => p.key));

    const scopedStudentSession = {
      activeRole: 'STUDENT',
      assignedRoles: ['SUPER_ADMIN', 'STUDENT'],
      roles: ['STUDENT'],
    };
    expect(hasAnyRole(scopedStudentSession, ['SUPER_ADMIN'])).toBe(false);
    expect(hasAssignedRole(scopedStudentSession, ['SUPER_ADMIN'])).toBe(true);
    expect(hasAssignedRole(scopedStudentSession, ['TEACHER'])).toBe(false);
    expect(hasAssignedRole({ roles: ['TEACHER'] }, ['TEACHER'])).toBe(true);
    expect(hasAssignedRole(null, ['STUDENT'])).toBe(false);
  });

  it('requireRole honors activeRole strictly and blocks cross-role privilege leakage', async () => {
    const multiRoleAsStudent = {
      userId: '11000000-0000-4000-8000-000000000099',
      activeRole: 'STUDENT',
      assignedRoles: ['SUPER_ADMIN', 'STUDENT'],
      roles: ['STUDENT'],
    };

    const deniedSuperAdmin = requireRole(multiRoleAsStudent, ['SUPER_ADMIN'], 'req_role_1');
    expect(deniedSuperAdmin).not.toBeNull();
    expect(deniedSuperAdmin.status).toBe(403);
    expect(await deniedSuperAdmin.json()).toMatchObject({
      error: { code: 'FORBIDDEN' },
      meta: { requestId: 'req_role_1' },
    });

    expect(requireRole(multiRoleAsStudent, ['STUDENT'], 'req_role_2')).toBeNull();

    // Even if roles array contains multiple roles, activeRole takes strict precedence.
    const unnarrowedRolesWithActiveStudent = {
      activeRole: 'STUDENT',
      assignedRoles: ['SUPER_ADMIN', 'COACHING_ADMIN', 'STUDENT'],
      roles: ['SUPER_ADMIN', 'COACHING_ADMIN', 'STUDENT'],
    };
    expect(requireRole(unnarrowedRolesWithActiveStudent, ['SUPER_ADMIN'])?.status).toBe(403);
    expect(requireRole(unnarrowedRolesWithActiveStudent, ['COACHING_ADMIN'])?.status).toBe(403);
    expect(requireRole(unnarrowedRolesWithActiveStudent, ['STUDENT'])).toBeNull();

    // COACHING_ADMIN activeRole cannot exercise SUPER_ADMIN-only operations
    const activeCoachingAdmin = {
      activeRole: 'COACHING_ADMIN',
      assignedRoles: ['SUPER_ADMIN', 'COACHING_ADMIN'],
      roles: ['COACHING_ADMIN'],
    };
    expect(requireRole(activeCoachingAdmin, ['SUPER_ADMIN'])?.status).toBe(403);
    expect(requireRole(activeCoachingAdmin, ['SUPER_ADMIN', 'COACHING_ADMIN'])).toBeNull();

    // Null activeRole evaluates session.roles
    expect(requireRole({ activeRole: null, roles: ['TEACHER'] }, ['TEACHER'])).toBeNull();
    expect(requireRole({ activeRole: null, roles: ['TEACHER'] }, ['STUDENT'])?.status).toBe(403);
  });

  it('prevents roles[0] or primaryRole regressions across all portal pages and confirms /parent/profile exists', () => {
    const appRoot = path.resolve(process.cwd(), 'src/app');
    const portalRoots = ['student', 'teacher', 'parent', 'admin'].map((dir) => path.join(appRoot, dir));
    const pageFiles = portalRoots.flatMap((dir) => collectPageFiles(dir));

    expect(pageFiles.length).toBeGreaterThanOrEqual(35);
    expect(fs.existsSync(path.join(appRoot, 'parent/profile/page.jsx'))).toBe(true);

    const offendingFiles = [];
    for (const filePath of pageFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      if (/roles\?\.\[0\]|roles\[0\]|\bprimaryRole\b/.test(content)) {
        offendingFiles.push(path.relative(process.cwd(), filePath));
      }
    }
    expect(offendingFiles).toEqual([]);
  });

  it('excludes finance navigation links from TEACHER and STUDENT roles', () => {
    const teacherLinks = getNavItemsForRole('TEACHER');
    const studentLinks = getNavItemsForRole('STUDENT');
    const parentLinks = getNavItemsForRole('PARENT');
    const adminLinks = getNavItemsForRole('COACHING_ADMIN');

    expect(teacherLinks.some((item) => /fee|finance/i.test(item.label) || /fee|finance/i.test(item.href))).toBe(false);
    expect(studentLinks.some((item) => /fee|finance/i.test(item.label) || /fee|finance/i.test(item.href))).toBe(false);
    expect(parentLinks.some((item) => item.href === '/parent/fees')).toBe(true);
    expect(adminLinks.some((item) => item.href === '/admin/finance')).toBe(true);
  });

  it('apiFetch includes credentials and unwraps or throws structured ApiClientError', async () => {
    const okFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { ok: true }, meta: { requestId: 'req_1' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', okFetch);

    const payload = await apiFetch('/api/v1/health');
    expect(payload.data.ok).toBe(true);
    expect(okFetch).toHaveBeenCalledWith(
      '/api/v1/health',
      expect.objectContaining({ credentials: 'include' })
    );

    const errFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'FORBIDDEN', message: 'Denied', details: [] },
          meta: { requestId: 'req_2' },
        }),
        { status: 403, headers: { 'content-type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', errFetch);

    await expect(apiFetch('/api/v1/finance/invoices')).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 403,
      code: 'FORBIDDEN',
      message: 'Denied',
    });
    expect(new ApiClientError('x', { status: 401 })).toBeInstanceOf(Error);
  });
});
