import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MOBILE_BOTTOM_NAV_HREFS,
  getBottomNavItemsForRole,
  getMobileDrawerItemsForRole,
  getNavItemsForRole,
} from '@/components/layout/nav-config';
import { BottomNav } from '@/components/layout/bottom-nav';
import { PortalShell } from '@/components/layout/portal-shell';
import {
  Sidebar,
  isChildHrefActive,
  isNavGroupActive,
} from '@/components/layout/sidebar';
import { Topbar } from '@/components/layout/topbar';
import { requireRole } from '@/lib/auth/session';

vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: ({ href, children, ...props }) => h('a', { href, ...props }, children),
  };
});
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

  it('restricts Admission Query navigation strictly to SUPER_ADMIN sidebar/drawer (not bottom nav or other roles)', () => {
    const superAdminLinks = getNavItemsForRole('SUPER_ADMIN');
    expect(
      superAdminLinks.some(
        (item) => item.href === '/admin/admission-queries' && item.label === 'Admission Query'
      )
    ).toBe(true);

    for (const role of ['COACHING_ADMIN', 'TEACHER', 'STUDENT', 'PARENT']) {
      const roleLinks = getNavItemsForRole(role);
      expect(
        roleLinks.some((item) => item.href === '/admin/admission-queries'),
        `role=${role}`
      ).toBe(false);
    }

    expect(MOBILE_BOTTOM_NAV_HREFS.SUPER_ADMIN).not.toContain('/admin/admission-queries');
  });

  it('includes School Results and Notices in all 5 roles navigation without entering MOBILE_BOTTOM_NAV_HREFS', () => {
    const expectedByRole = {
      SUPER_ADMIN: { schoolResults: '/admin/school-results', notices: '/admin/notices' },
      COACHING_ADMIN: { schoolResults: '/admin/school-results', notices: '/admin/notices' },
      TEACHER: { schoolResults: '/teacher/school-results', notices: '/teacher/notices' },
      STUDENT: { schoolResults: '/student/school-results', notices: '/student/notices' },
      PARENT: { schoolResults: '/parent/school-results', notices: '/parent/notices' },
    };

    for (const [role, hrefs] of Object.entries(expectedByRole)) {
      const roleLinks = getNavItemsForRole(role);
      const bottomHrefs = MOBILE_BOTTOM_NAV_HREFS[role];

      expect(
        roleLinks.some(
          (item) => item.label === 'School Results' && item.href === hrefs.schoolResults
        ),
        `${role} has School Results`
      ).toBe(true);
      expect(
        roleLinks.some((item) => item.label === 'Notices' && item.href === hrefs.notices),
        `${role} has Notices`
      ).toBe(true);
      expect(bottomHrefs, `${role} bottom nav excludes School Results`).not.toContain(
        hrefs.schoolResults
      );
      expect(bottomHrefs, `${role} bottom nav excludes Notices`).not.toContain(hrefs.notices);
    }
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

const APPROVED_TOP5_BOTTOM_HREFS = {
  SUPER_ADMIN: [
    '/admin/dashboard',
    '/admin/students',
    '/admin/attendance',
    '/admin/finance',
    '/admin/users',
  ],
  COACHING_ADMIN: [
    '/admin/dashboard',
    '/admin/students',
    '/admin/attendance',
    '/admin/finance',
    '/admin/timetable',
  ],
  TEACHER: [
    '/teacher/dashboard',
    '/teacher/my-classes',
    '/teacher/attendance',
    '/teacher/examinations',
    '/teacher/timetable',
  ],
  STUDENT: [
    '/student/dashboard',
    '/student/attendance',
    '/student/timetable',
    '/student/results',
    '/student/performance',
  ],
  PARENT: [
    '/parent/dashboard',
    '/parent/attendance',
    '/parent/exam-results',
    '/parent/timetable',
    '/parent/fees',
  ],
};

const APPROVED_ADMIN_NAV_GROUPS = [
  {
    label: 'Academics',
    href: '/admin/academics',
    children: [
      { label: 'Academic Sessions', href: '/admin/academics?tab=sessions' },
      { label: 'Classes', href: '/admin/academics?tab=classes' },
      { label: 'Subjects', href: '/admin/academics?tab=subjects' },
      { label: 'Class Subjects & Teachers', href: '/admin/academics?tab=curriculum' },
    ],
  },
  {
    label: 'Attendance',
    href: '/admin/attendance',
    children: [
      { label: 'Daily Registers', href: '/admin/attendance?tab=daily' },
      { label: 'Period Registers', href: '/admin/attendance?tab=period' },
      { label: 'Attendance Summary', href: '/admin/attendance?tab=summary' },
      { label: 'Audit Corrections', href: '/admin/attendance?tab=corrections' },
      { label: 'Teacher Attendance', href: '/admin/teacher-attendance' },
    ],
  },
  {
    label: 'Examinations',
    href: '/admin/examinations',
    children: [
      { label: 'Examinations', href: '/admin/examinations?tab=exams' },
      { label: 'Subjects & Marks', href: '/admin/examinations?tab=marks' },
      { label: 'Results & Report Cards', href: '/admin/examinations?tab=results' },
      { label: 'Grading & Daily Perf', href: '/admin/examinations?tab=scales' },
    ],
  },
  {
    label: 'Timetable',
    href: '/admin/timetable',
    children: [
      { label: 'Weekly Matrix', href: '/admin/timetable?tab=matrix' },
      { label: 'Rooms Catalog', href: '/admin/timetable?tab=rooms' },
      { label: 'Academic Calendar', href: '/admin/timetable?tab=calendar' },
    ],
  },
  {
    label: 'Finance & Mess Fees',
    href: '/admin/finance',
    children: [
      { label: 'Student Fees', href: '/admin/finance?tab=invoices' },
      { label: 'Payments', href: '/admin/finance?tab=payments' },
      { label: 'Fee Rates', href: '/admin/finance?tab=setup' },
      { label: 'Teacher Salaries', href: '/admin/finance?tab=teachers' },
    ],
  },
];

function escapeHtml(text) {
  return String(text).replaceAll('&', '&amp;');
}

function findButtonByLabel(containerHtml, label) {
  const buttons = containerHtml.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
  const escapedLabel = escapeHtml(label);
  return buttons.find((buttonHtml) => buttonHtml.includes(`>${escapedLabel}<`)) ?? null;
}

describe('Mobile Navigation & Shell Stabilization', () => {
  it('partitions each role into strictly 5 approved bottom nav items and disjoint mobile drawer items equal to full nav', () => {
    for (const [role, expectedTop5] of Object.entries(APPROVED_TOP5_BOTTOM_HREFS)) {
      const fullNavItems = getNavItemsForRole(role);
      const bottomItems = getBottomNavItemsForRole(role);
      const drawerItems = getMobileDrawerItemsForRole(role);

      expect(bottomItems).toHaveLength(5);
      expect(bottomItems.map((item) => item.href)).toEqual(expectedTop5);
      for (const item of bottomItems) {
        expect(typeof item.label).toBe('string');
        expect(item.label.length).toBeGreaterThan(0);
        expect(typeof item.mobileLabel).toBe('string');
        expect(item.mobileLabel.length).toBeGreaterThan(0);
      }

      const bottomHrefs = bottomItems.map((item) => item.href);
      const drawerHrefs = drawerItems.map((item) => item.href);
      const fullHrefs = fullNavItems.map((item) => item.href);

      expect(new Set(bottomHrefs).size).toBe(bottomHrefs.length);
      expect(new Set(drawerHrefs).size).toBe(drawerHrefs.length);

      const drawerHrefSet = new Set(drawerHrefs);
      const overlappingHrefs = bottomHrefs.filter((href) => drawerHrefSet.has(href));
      expect(overlappingHrefs).toEqual([]);

      const combinedHrefs = [...bottomHrefs, ...drawerHrefs];
      expect(combinedHrefs).toHaveLength(fullHrefs.length);
      expect(new Set(combinedHrefs)).toEqual(new Set(fullHrefs));
    }
  });

  it('excludes student fee/invoice/finance links from TEACHER and all fee/payment links from STUDENT bottom bar and mobile drawer', () => {
    const studentForbidden = /fee|finance|invoice|payment/i;
    const teacherForbidden = /fee|finance|invoice|assigned-fees/i;

    for (const role of ['TEACHER', 'STUDENT']) {
      const forbiddenPattern = role === 'STUDENT' ? studentForbidden : teacherForbidden;
      const mobileItems = [
        ...getBottomNavItemsForRole(role),
        ...getMobileDrawerItemsForRole(role),
      ];
      expect(mobileItems.length).toBeGreaterThan(0);

      for (const item of mobileItems) {
        expect(forbiddenPattern.test(item.href)).toBe(false);
        expect(forbiddenPattern.test(item.label)).toBe(false);
        if (item.mobileLabel) {
          expect(forbiddenPattern.test(item.mobileLabel)).toBe(false);
        }
        if (Array.isArray(item.children)) {
          for (const child of item.children) {
            expect(forbiddenPattern.test(child.href)).toBe(false);
            expect(forbiddenPattern.test(child.label)).toBe(false);
          }
        }
      }
    }
  });

  it('returns empty arrays for unknown, empty, null, undefined, or prototype-key roles', () => {
    for (const invalidRole of ['UNKNOWN', 'GUEST', '', '   ', null, undefined, 'toString']) {
      expect(getBottomNavItemsForRole(invalidRole)).toEqual([]);
      expect(getMobileDrawerItemsForRole(invalidRole)).toEqual([]);
    }
  });

  it('renders BottomNav with 5 direct tabs and no More overflow button', () => {
    const bottomNavPath = path.resolve(process.cwd(), 'src/components/layout/bottom-nav.jsx');
    const bottomNavSource = fs.readFileSync(bottomNavPath, 'utf8');

    expect(bottomNavSource).toContain('items.slice(0, 5)');
    expect(bottomNavSource).not.toContain('onOpenMore');
    expect(bottomNavSource).not.toMatch(/['"]More['"]/);

    for (const [role, expectedTop5] of Object.entries(APPROVED_TOP5_BOTTOM_HREFS)) {
      const bottomItems = getBottomNavItemsForRole(role);
      const html = renderToStaticMarkup(
        createElement(BottomNav, {
          items: bottomItems,
          activePath: expectedTop5[0],
        })
      );

      const renderedHrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
      expect(renderedHrefs).toEqual(expectedTop5);
      for (const item of bottomItems) {
        expect(html).toContain(item.mobileLabel || item.label);
      }
      expect(html).not.toContain('<button');
      expect(html).not.toMatch(/>\s*More\s*</i);
    }

    expect(renderToStaticMarkup(createElement(BottomNav, { items: [], activePath: '/' }))).toBe('');

    // Even if more than 5 items are passed defensively, BottomNav caps at 5 direct tabs.
    const fullAdminHtml = renderToStaticMarkup(
      createElement(BottomNav, {
        items: getNavItemsForRole('SUPER_ADMIN'),
        activePath: '/admin/dashboard',
      })
    );
    const cappedHrefs = [...fullAdminHtml.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
    expect(cappedHrefs).toHaveLength(5);
    expect(fullAdminHtml).not.toContain('<button');
  });

  it('wires PortalShell with separate mobileItems and bottomNavItems and keeps Sidebar mobile drawer disjoint from BottomNav', () => {
    const portalShellPath = path.resolve(process.cwd(), 'src/components/layout/portal-shell.jsx');
    const portalShellSource = fs.readFileSync(portalShellPath, 'utf8');

    expect(portalShellSource).toContain('getBottomNavItemsForRole');
    expect(portalShellSource).toContain('getMobileDrawerItemsForRole');
    expect(portalShellSource).toContain('mobileItems={mobileDrawerItems}');
    expect(portalShellSource).toContain('items={bottomNavItems}');
    expect(portalShellSource).not.toContain('onOpenMore');

    for (const role of Object.keys(APPROVED_TOP5_BOTTOM_HREFS)) {
      const fullItems = getNavItemsForRole(role);
      const bottomItems = getBottomNavItemsForRole(role);
      const drawerItems = getMobileDrawerItemsForRole(role);

      const shellHtml = renderToStaticMarkup(
        createElement(
          PortalShell,
          {
            roleName: role,
            roleLabel: role,
            pageTitle: `${role} Dashboard`,
            activePath: bottomItems[0].href,
            userLabel: '+919876543210',
          },
          createElement('div', null, 'Child content')
        )
      );

      const asideMatch = shellHtml.match(/<aside[\s\S]*?<\/aside>/);
      const bottomNavMatch = shellHtml.match(
        /<nav[^>]*aria-label="Mobile bottom navigation"[\s\S]*?<\/nav>/
      );
      expect(asideMatch).not.toBeNull();
      expect(bottomNavMatch).not.toBeNull();

      const asideHrefs = [...asideMatch[0].matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
      const bottomNavHrefs = [...bottomNavMatch[0].matchAll(/href="([^"]+)"/g)].map(
        (match) => match[1]
      );

      const expectedFlatHrefs = (navList) =>
        navList.filter((item) => !item.children?.length).map((item) => item.href);
      const getGroupItems = (navList) =>
        navList.filter((item) => Array.isArray(item.children) && item.children.length > 0);

      expect(asideHrefs).toEqual(expectedFlatHrefs(fullItems));
      expect(bottomNavHrefs).toEqual(bottomItems.map((item) => item.href));
      expect(shellHtml).toContain('aria-label="Open navigation menu"');
      expect(bottomNavMatch[0]).not.toContain('<button');
      expect(bottomNavMatch[0]).not.toMatch(/>\s*More\s*</i);

      for (const groupItem of getGroupItems(fullItems)) {
        const buttonHtml = findButtonByLabel(asideMatch[0], groupItem.label);
        expect(buttonHtml, `${role} shell aside button for ${groupItem.label}`).not.toBeNull();
        expect(buttonHtml).toContain('aria-expanded="false"');
        expect(buttonHtml).toMatch(/aria-controls="[^"]+"/);
        expect(buttonHtml).not.toContain('aria-current="page"');
        for (const child of groupItem.children) {
          expect(asideMatch[0]).not.toContain(`href="${child.href}"`);
        }
      }

      const sidebarDrawerHtml = renderToStaticMarkup(
        createElement(Sidebar, {
          items: fullItems,
          mobileItems: drawerItems,
          activePath: bottomItems[0].href,
          roleLabel: role,
          openMobile: true,
          onCloseMobile: () => {},
        })
      );

      const desktopNavMatch = sidebarDrawerHtml.match(/<aside[\s\S]*?<\/aside>/);
      const mobileDialogMatch = sidebarDrawerHtml.match(/role="dialog"[\s\S]*$/);
      expect(desktopNavMatch).not.toBeNull();
      expect(mobileDialogMatch).not.toBeNull();

      const desktopHrefs = [...desktopNavMatch[0].matchAll(/href="([^"]+)"/g)].map(
        (match) => match[1]
      );
      const mobileDialogHrefs = [...mobileDialogMatch[0].matchAll(/href="([^"]+)"/g)].map(
        (match) => match[1]
      );

      expect(desktopHrefs).toEqual(expectedFlatHrefs(fullItems));
      expect(mobileDialogHrefs).toEqual(expectedFlatHrefs(drawerItems));

      for (const [containerName, containerHtml, navList] of [
        ['desktop', desktopNavMatch[0], fullItems],
        ['mobile', mobileDialogMatch[0], drawerItems],
      ]) {
        for (const groupItem of getGroupItems(navList)) {
          const buttonHtml = findButtonByLabel(containerHtml, groupItem.label);
          expect(buttonHtml, `${role} ${containerName} button for ${groupItem.label}`).not.toBeNull();
          expect(buttonHtml).toContain('aria-expanded="false"');
          expect(buttonHtml).toMatch(/aria-controls="[^"]+"/);
          expect(buttonHtml).not.toContain('aria-current="page"');
          for (const child of groupItem.children) {
            expect(containerHtml).not.toContain(`href="${child.href}"`);
          }
        }
      }

      const bottomHrefSet = new Set(bottomItems.map((item) => item.href));
      expect(mobileDialogHrefs.some((href) => bottomHrefSet.has(href))).toBe(false);
    }

    const emptyShellHtml = renderToStaticMarkup(
      createElement(
        PortalShell,
        {
          roleName: '',
          pageTitle: 'Portal Selector',
          activePath: '/dashboard',
        },
        createElement('div', null, 'Select portal')
      )
    );
    expect(emptyShellHtml).not.toContain('aria-label="Open navigation menu"');
    expect(emptyShellHtml).not.toContain('aria-label="Mobile bottom navigation"');
  });

  it('forwards cloned sub-navigation children for admin drawer groups without changing Top-5 BottomNav', () => {
    const expectedDrawerGroupHrefs = {
      SUPER_ADMIN: ['/admin/academics', '/admin/examinations', '/admin/timetable'],
      COACHING_ADMIN: ['/admin/academics', '/admin/examinations'],
    };

    for (const role of ['SUPER_ADMIN', 'COACHING_ADMIN']) {
      const fullItems = getNavItemsForRole(role);
      const drawerItems = getMobileDrawerItemsForRole(role);
      const bottomHrefs = getBottomNavItemsForRole(role).map((item) => item.href);

      expect(bottomHrefs).toEqual(APPROVED_TOP5_BOTTOM_HREFS[role]);
      const drawerGroups = drawerItems.filter(
        (item) => Array.isArray(item.children) && item.children.length > 0
      );
      expect(drawerGroups.map((item) => item.href)).toEqual(expectedDrawerGroupHrefs[role]);

      for (const group of APPROVED_ADMIN_NAV_GROUPS) {
        const navGroup = fullItems.find((item) => item.href === group.href);
        expect(navGroup?.children).toEqual(group.children);

        const drawerGroup = drawerItems.find((item) => item.href === group.href);
        if (expectedDrawerGroupHrefs[role].includes(group.href)) {
          expect(drawerGroup?.children).toEqual(group.children);
          expect(bottomHrefs).not.toContain(group.href);

          // Returned drawer children must be cloned so caller mutations cannot affect shared nav config.
          const originalLabel = group.children[0].label;
          drawerGroup.children[0].label = 'Mutated';
          expect(
            getNavItemsForRole(role).find((item) => item.href === group.href)?.children[0].label
          ).toBe(originalLabel);
        } else {
          expect(drawerGroup).toBeUndefined();
          expect(bottomHrefs).toContain(group.href);
        }
      }
    }
  });

  it('evaluates query-aware group and child active helpers cleanly and keeps Sidebar SSR prop-driven', () => {
    const sidebarSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/layout/sidebar.jsx'),
      'utf8'
    );
    expect(sidebarSource).not.toContain('next/navigation');
    expect(sidebarSource).not.toMatch(/useState\([^)]*(?:window|sessionStorage|localStorage)/);

    // 2-arg backward compatibility for /admin/academics
    expect(isChildHrefActive('/admin/academics?tab=sessions', '/admin/academics')).toBe(true);
    expect(isChildHrefActive('/admin/academics?tab=classes', '/admin/academics')).toBe(false);
    expect(isChildHrefActive('/admin/academics?tab=classes', '/admin/academics?tab=classes')).toBe(true);
    expect(isChildHrefActive('/admin/academics?tab=sessions', '/admin/academics?tab=classes')).toBe(false);
    expect(isChildHrefActive('/admin/academics?tab=sessions', '/admin/dashboard')).toBe(false);
    expect(isChildHrefActive('/admin/academics?tab=sessions', '')).toBe(false);

    // 3-arg defaultChildHref compatibility across all 5 admin groups
    for (const group of APPROVED_ADMIN_NAV_GROUPS) {
      const navGroup = getNavItemsForRole('SUPER_ADMIN').find((item) => item.href === group.href);
      const defaultChildHref = group.children[0].href;
      const alternateChildHref = group.children[1].href;

      expect(isChildHrefActive(defaultChildHref, group.href, defaultChildHref)).toBe(true);
      expect(isChildHrefActive(alternateChildHref, group.href, defaultChildHref)).toBe(false);
      expect(isChildHrefActive(alternateChildHref, alternateChildHref, defaultChildHref)).toBe(true);
      expect(isChildHrefActive(defaultChildHref, alternateChildHref, defaultChildHref)).toBe(false);
      expect(isChildHrefActive(defaultChildHref, '/admin/dashboard', defaultChildHref)).toBe(false);
      expect(isChildHrefActive(defaultChildHref, '', defaultChildHref)).toBe(false);

      expect(isNavGroupActive(navGroup, group.href)).toBe(true);
      expect(isNavGroupActive(navGroup, alternateChildHref)).toBe(true);
      expect(isNavGroupActive(navGroup, `${group.href}/details`)).toBe(true);
      expect(isNavGroupActive(navGroup, `${group.href}-extra`)).toBe(false);
      expect(isNavGroupActive(navGroup, '/admin/dashboard')).toBe(false);
      expect(isNavGroupActive(navGroup, '')).toBe(false);
    }
  });

  it('expands all 5 admin collapsible groups with strict single child aria-current and unique panel IDs', () => {
    for (const role of ['SUPER_ADMIN', 'COACHING_ADMIN']) {
      const fullItems = getNavItemsForRole(role);
      const drawerItems = getMobileDrawerItemsForRole(role);
      const drawerGroupHrefs = new Set(drawerItems.map((item) => item.href));

      for (const group of APPROVED_ADMIN_NAV_GROUPS) {
        const expectedSubHrefs = group.children.map((child) => child.href);
        const cases = [
          { activePath: group.href, expectedActiveChild: expectedSubHrefs[0] },
          ...expectedSubHrefs.map((subHref) => ({
            activePath: subHref,
            expectedActiveChild: subHref,
          })),
        ];

        for (const { activePath, expectedActiveChild } of cases) {
          const html = renderToStaticMarkup(
            createElement(Sidebar, {
              items: fullItems,
              mobileItems: drawerItems,
              activePath,
              roleLabel: role,
              openMobile: true,
              onCloseMobile: () => {},
            })
          );

          const desktopAside = html.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';
          const mobileDialog = html.match(/role="dialog"[\s\S]*$/)?.[0] ?? '';
          expect(desktopAside).not.toBe('');
          expect(mobileDialog).not.toBe('');

          const containers = [['desktop', desktopAside]];
          if (drawerGroupHrefs.has(group.href)) {
            containers.push(['mobile', mobileDialog]);
          } else {
            expect(findButtonByLabel(mobileDialog, group.label)).toBeNull();
          }

          const panelIds = {};
          for (const [containerName, containerHtml] of containers) {
            const buttonHtml = findButtonByLabel(containerHtml, group.label);
            expect(buttonHtml, `${role} ${activePath} ${containerName}`).not.toBeNull();
            expect(buttonHtml).toContain('aria-expanded="true"');
            expect(buttonHtml).not.toContain('aria-current="page"');

            // All other collapsible groups present in this container stay collapsed.
            for (const otherGroup of APPROVED_ADMIN_NAV_GROUPS) {
              if (otherGroup.href === group.href) continue;
              if (containerName === 'mobile' && !drawerGroupHrefs.has(otherGroup.href)) continue;
              const otherButtonHtml = findButtonByLabel(containerHtml, otherGroup.label);
              expect(
                otherButtonHtml,
                `${role} ${activePath} ${containerName} collapsed ${otherGroup.label}`
              ).not.toBeNull();
              expect(otherButtonHtml).toContain('aria-expanded="false"');
            }

            const controlsMatch = buttonHtml.match(/aria-controls="([^"]+)"/);
            expect(controlsMatch).not.toBeNull();
            const panelId = controlsMatch[1];
            panelIds[containerName] = panelId;

            const escapedPanelId = panelId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const subNavMatch = containerHtml.match(
              new RegExp(`<ul[^>]*id="${escapedPanelId}"[^>]*>[\\s\\S]*?<\\/ul>`)
            );
            expect(subNavMatch).not.toBeNull();

            const subLinks = [...subNavMatch[0].matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
            expect(subLinks).toEqual(expectedSubHrefs);

            const activeLinks = [...containerHtml.matchAll(/<a\b[^>]*aria-current="page"[^>]*>/g)].map(
              (m) => m[0]
            );
            expect(activeLinks).toHaveLength(1);
            expect(activeLinks[0]).toContain(`href="${expectedActiveChild}"`);

            if (containerName === 'mobile') {
              expect(buttonHtml).toContain('min-h-[44px]');
              expect(buttonHtml).toContain('touch-manipulation');
              expect(activeLinks[0]).toContain('min-h-[44px]');
              expect(activeLinks[0]).toContain('touch-manipulation');
            }
          }

          if (drawerGroupHrefs.has(group.href)) {
            expect(panelIds.desktop).not.toBe(panelIds.mobile);
          }
        }
      }

      // PortalShell integration check with activePath=/admin/finance?tab=teachers
      const shellHtml = renderToStaticMarkup(
        createElement(
          PortalShell,
          {
            roleName: role,
            roleLabel: role,
            pageTitle: 'Finance & Mess Fees',
            activePath: '/admin/finance?tab=teachers',
            userLabel: '+919876543210',
          },
          createElement('div', null, 'Finance content')
        )
      );
      const shellAside = shellHtml.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';
      const financeButtonHtml = findButtonByLabel(shellAside, 'Finance & Mess Fees');
      expect(financeButtonHtml).not.toBeNull();
      expect(financeButtonHtml).toContain('aria-expanded="true"');
      for (const otherGroup of APPROVED_ADMIN_NAV_GROUPS) {
        if (otherGroup.href === '/admin/finance') continue;
        expect(findButtonByLabel(shellAside, otherGroup.label)).toContain('aria-expanded="false"');
      }
      const financeGroup = APPROVED_ADMIN_NAV_GROUPS.find((g) => g.href === '/admin/finance');
      for (const child of financeGroup.children) {
        expect(shellAside).toContain(`href="${child.href}"`);
      }
      const shellActiveLinks = [...shellAside.matchAll(/<a\b[^>]*aria-current="page"[^>]*>/g)].map(
        (m) => m[0]
      );
      expect(shellActiveLinks).toHaveLength(1);
      expect(shellActiveLinks[0]).toContain('href="/admin/finance?tab=teachers"');
    }
  });

  it('preserves BottomNav aria-current="page" when activePath includes query parameters', () => {
    const queryCases = [
      { role: 'SUPER_ADMIN', activePath: '/admin/attendance?tab=period', expectedHref: '/admin/attendance' },
      { role: 'SUPER_ADMIN', activePath: '/admin/finance?tab=teachers', expectedHref: '/admin/finance' },
      { role: 'COACHING_ADMIN', activePath: '/admin/attendance?tab=period', expectedHref: '/admin/attendance' },
      { role: 'COACHING_ADMIN', activePath: '/admin/finance?tab=teachers', expectedHref: '/admin/finance' },
      { role: 'COACHING_ADMIN', activePath: '/admin/timetable?tab=rooms', expectedHref: '/admin/timetable' },
    ];

    for (const { role, activePath, expectedHref } of queryCases) {
      const html = renderToStaticMarkup(
        createElement(BottomNav, {
          items: getBottomNavItemsForRole(role),
          activePath,
        })
      );
      const activeLinks = [...html.matchAll(/<a\b[^>]*aria-current="page"[^>]*>/g)].map((m) => m[0]);
      expect(activeLinks, `${role} ${activePath}`).toHaveLength(1);
      expect(activeLinks[0]).toContain(`href="${expectedHref}"`);
    }
  });

  it('nests Teacher Attendance under Attendance with matchHrefs BottomNav and Sidebar highlighting', () => {
    for (const role of ['SUPER_ADMIN', 'COACHING_ADMIN']) {
      const fullItems = getNavItemsForRole(role);
      expect(fullItems.some((item) => item.href === '/admin/teacher-attendance')).toBe(false);

      const attendanceGroup = fullItems.find((item) => item.href === '/admin/attendance');
      expect(attendanceGroup?.children).toHaveLength(5);
      expect(attendanceGroup?.children[4]).toEqual({
        label: 'Teacher Attendance',
        href: '/admin/teacher-attendance',
      });
      expect(isNavGroupActive(attendanceGroup, '/admin/teacher-attendance')).toBe(true);

      const bottomItems = getBottomNavItemsForRole(role);
      const attendanceBottomItem = bottomItems.find((item) => item.href === '/admin/attendance');
      expect(attendanceBottomItem?.matchHrefs).toEqual(['/admin/teacher-attendance']);
      for (const item of bottomItems) {
        if (item.href !== '/admin/attendance') {
          expect(item.matchHrefs).toBeUndefined();
        }
      }

      for (const activePath of ['/admin/teacher-attendance', '/admin/teacher-attendance/details']) {
        const bottomHtml = renderToStaticMarkup(
          createElement(BottomNav, {
            items: bottomItems,
            activePath,
          })
        );
        const bottomActiveLinks = [
          ...bottomHtml.matchAll(/<a\b[^>]*aria-current="page"[^>]*>/g),
        ].map((m) => m[0]);
        expect(bottomActiveLinks, `${role} BottomNav ${activePath}`).toHaveLength(1);
        expect(bottomActiveLinks[0]).toContain('href="/admin/attendance"');
      }

      const sidebarHtml = renderToStaticMarkup(
        createElement(Sidebar, {
          items: fullItems,
          mobileItems: getMobileDrawerItemsForRole(role),
          activePath: '/admin/teacher-attendance',
          roleLabel: role,
          openMobile: true,
          onCloseMobile: () => {},
        })
      );
      const desktopAside = sidebarHtml.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';
      const attendanceButton = findButtonByLabel(desktopAside, 'Attendance');
      expect(attendanceButton).not.toBeNull();
      expect(attendanceButton).toContain('aria-expanded="true"');

      const activeLinks = [...desktopAside.matchAll(/<a\b[^>]*aria-current="page"[^>]*>/g)].map(
        (m) => m[0]
      );
      expect(activeLinks).toHaveLength(1);
      expect(activeLinks[0]).toContain('href="/admin/teacher-attendance"');
    }
  });

  it('pins Sidebar header and footer with a scrollable nav region and z-50 mobile drawer overlay', () => {
    const html = renderToStaticMarkup(
      createElement(Sidebar, {
        items: getNavItemsForRole('SUPER_ADMIN'),
        mobileItems: getMobileDrawerItemsForRole('SUPER_ADMIN'),
        activePath: '/admin/dashboard',
        roleLabel: 'Super Administrator',
        openMobile: true,
        onCloseMobile: () => {},
        onLogout: () => {},
      })
    );

    const asideMatch = html.match(/<aside[^>]*>/);
    expect(asideMatch).not.toBeNull();
    expect(asideMatch[0]).toContain('overflow-hidden');
    expect(asideMatch[0]).not.toContain('overflow-y-auto');

    expect(html).toMatch(/<div[^>]*class="[^"]*fixed inset-0 z-50 flex lg:hidden[^"]*"/);

    const dialogMatch = html.match(/<div[^>]*role="dialog"[^>]*>/);
    expect(dialogMatch).not.toBeNull();
    expect(dialogMatch[0]).toContain('overflow-hidden');
    expect(dialogMatch[0]).not.toContain('overflow-y-auto');

    for (const container of [
      html.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '',
      html.match(/<div[^>]*role="dialog"[\s\S]*$/)?.[0] ?? '',
    ]) {
      expect(container).toContain('flex h-full min-h-0 flex-col overflow-hidden');
      const headerMatch = container.match(/<div[^>]*class="[^"]*shrink-0[^"]*border-b border-fk-border[^"]*"/);
      expect(headerMatch).not.toBeNull();
      const navMatch = container.match(/<nav[^>]*>/);
      expect(navMatch).not.toBeNull();
      expect(navMatch[0]).toContain('min-h-0');
      expect(navMatch[0]).toContain('flex-1');
      expect(navMatch[0]).toContain('overflow-y-auto');
      expect(navMatch[0]).toContain('sms-sidebar-scroll');
      const footerMatch = container.match(/<div[^>]*class="[^"]*shrink-0[^"]*border-t border-fk-border[^"]*"/);
      expect(footerMatch).not.toBeNull();
    }
  });

  it('confirms teacher and parent dashboards contain no QUICK_LINKS duplicate navigation cards', () => {
    const teacherDashboardPath = path.resolve(
      process.cwd(),
      'src/app/teacher/dashboard/page.jsx'
    );
    const parentDashboardPath = path.resolve(
      process.cwd(),
      'src/app/parent/dashboard/page.jsx'
    );

    const teacherSource = fs.readFileSync(teacherDashboardPath, 'utf8');
    const parentSource = fs.readFileSync(parentDashboardPath, 'utf8');

    for (const source of [teacherSource, parentSource]) {
      expect(source).not.toMatch(/QUICK_LINKS/);
      expect(source).not.toMatch(/Quick Links/);
      expect(source).not.toContain('lg:hidden');
    }
  });

  it('removes Sign out from Topbar and PortalShell header while keeping it in Sidebar desktop and mobile drawer', () => {
    const topbarHtml = renderToStaticMarkup(
      createElement(Topbar, {
        title: 'Admin Dashboard',
        userLabel: '+919876543210',
        roleLabel: 'Super Administrator',
        onOpenMobileMenu: () => {},
        onLogout: () => {},
      })
    );
    const topbarHeader = topbarHtml.match(/<header[\s\S]*?<\/header>/)?.[0] ?? '';
    expect(topbarHeader).not.toBe('');
    expect(topbarHeader).not.toContain('aria-label="Sign out"');
    expect(topbarHeader).not.toContain('Sign out');
    expect(topbarHeader).toContain('aria-label="Open navigation menu"');

    const topbarSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/layout/topbar.jsx'),
      'utf8'
    );
    expect(topbarSource).not.toContain('onLogout');
    expect(topbarSource).not.toContain('LogoutIcon');
    expect(/\r(?!\n)/.test(topbarSource)).toBe(false);

    for (const role of Object.keys(APPROVED_TOP5_BOTTOM_HREFS)) {
      const shellHtml = renderToStaticMarkup(
        createElement(
          PortalShell,
          {
            roleName: role,
            roleLabel: role,
            pageTitle: `${role} Dashboard`,
            activePath: APPROVED_TOP5_BOTTOM_HREFS[role][0],
            userLabel: '+919876543210',
            onLogout: () => {},
          },
          createElement('div', null, 'Portal body')
        )
      );

      const headerHtml = shellHtml.match(/<header[\s\S]*?<\/header>/)?.[0] ?? '';
      const asideHtml = shellHtml.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';
      expect(headerHtml).not.toBe('');
      expect(asideHtml).not.toBe('');
      expect(headerHtml).not.toContain('aria-label="Sign out"');
      expect(headerHtml).not.toContain('Sign out');
      expect(asideHtml).toContain('Sign out');

      const sidebarHtml = renderToStaticMarkup(
        createElement(Sidebar, {
          items: getNavItemsForRole(role),
          mobileItems: getMobileDrawerItemsForRole(role),
          activePath: APPROVED_TOP5_BOTTOM_HREFS[role][0],
          roleLabel: role,
          openMobile: true,
          onCloseMobile: () => {},
          onLogout: () => {},
        })
      );
      const desktopAside = sidebarHtml.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';
      const mobileDialog = sidebarHtml.match(/role="dialog"[\s\S]*$/)?.[0] ?? '';
      expect(desktopAside).toContain('Sign out');
      expect(mobileDialog).toContain('Sign out');
    }
  });
});
