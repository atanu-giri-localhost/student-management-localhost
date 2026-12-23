/**
 * Presentation-only role navigation links matching FRONTEND_AND_UI_SPEC.
 * Note: UI navigation is never an authorization boundary; server RBAC enforces all routes.
 */

const ACADEMICS_NAV_ITEM = {
  label: 'Academics',
  href: '/admin/academics',
  children: [
    { label: 'Academic Sessions', href: '/admin/academics?tab=sessions' },
    { label: 'Classes', href: '/admin/academics?tab=classes' },
    { label: 'Subjects', href: '/admin/academics?tab=subjects' },
    { label: 'Class Subjects & Teachers', href: '/admin/academics?tab=curriculum' },
  ],
};

const ATTENDANCE_NAV_ITEM = {
  label: 'Attendance',
  href: '/admin/attendance',
  children: [
    { label: 'Daily Registers', href: '/admin/attendance?tab=daily' },
    { label: 'Period Registers', href: '/admin/attendance?tab=period' },
    { label: 'Attendance Summary', href: '/admin/attendance?tab=summary' },
    { label: 'Audit Corrections', href: '/admin/attendance?tab=corrections' },
    { label: 'Teacher Attendance', href: '/admin/teacher-attendance' },
  ],
};

const EXAMINATIONS_NAV_ITEM = {
  label: 'Examinations',
  href: '/admin/examinations',
  children: [
    { label: 'Examinations', href: '/admin/examinations?tab=exams' },
    { label: 'Subjects & Marks', href: '/admin/examinations?tab=marks' },
    { label: 'Results & Report Cards', href: '/admin/examinations?tab=results' },
    { label: 'Grading & Daily Perf', href: '/admin/examinations?tab=scales' },
  ],
};

const TIMETABLE_NAV_ITEM = {
  label: 'Timetable',
  href: '/admin/timetable',
  children: [
    { label: 'Weekly Matrix', href: '/admin/timetable?tab=matrix' },
    { label: 'Rooms Catalog', href: '/admin/timetable?tab=rooms' },
    { label: 'Academic Calendar', href: '/admin/timetable?tab=calendar' },
  ],
};

const FINANCE_NAV_ITEM = {
  label: 'Finance & Mess Fees',
  href: '/admin/finance',
  children: [
    { label: 'Student Fees', href: '/admin/finance?tab=invoices' },
    { label: 'Payments', href: '/admin/finance?tab=payments' },
    { label: 'Fee Rates', href: '/admin/finance?tab=setup' },
    { label: 'Teacher Salaries', href: '/admin/finance?tab=teachers' },
  ],
};

export const ROLE_PORTAL_NAVIGATION = {
  SUPER_ADMIN: [
    { label: 'Dashboard', href: '/admin/dashboard' },
    { label: 'Students', href: '/admin/students' },
    { label: 'Parents', href: '/admin/parents' },
    { label: 'Teachers', href: '/admin/teachers' },
    ACADEMICS_NAV_ITEM,
    ATTENDANCE_NAV_ITEM,
    EXAMINATIONS_NAV_ITEM,
    TIMETABLE_NAV_ITEM,
    FINANCE_NAV_ITEM,
    { label: 'School Results', href: '/admin/school-results' },
    { label: 'Notices', href: '/admin/notices' },
    { label: 'Reports', href: '/admin/reports' },
    { label: 'Users & Admins', href: '/admin/users' },
    { label: 'Admission Query', href: '/admin/admission-queries' },
    { label: 'Settings', href: '/admin/settings' },
  ],
  COACHING_ADMIN: [
    { label: 'Dashboard', href: '/admin/dashboard' },
    { label: 'Students', href: '/admin/students' },
    { label: 'Parents', href: '/admin/parents' },
    { label: 'Teachers', href: '/admin/teachers' },
    ACADEMICS_NAV_ITEM,
    ATTENDANCE_NAV_ITEM,
    EXAMINATIONS_NAV_ITEM,
    TIMETABLE_NAV_ITEM,
    FINANCE_NAV_ITEM,
    { label: 'School Results', href: '/admin/school-results' },
    { label: 'Notices', href: '/admin/notices' },
    { label: 'Reports', href: '/admin/reports' },
    { label: 'Settings', href: '/admin/settings' },
  ],
  TEACHER: [
    { label: 'Dashboard', href: '/teacher/dashboard' },
    { label: 'My Classes', href: '/teacher/my-classes' },
    { label: 'Attendance', href: '/teacher/attendance' },
    { label: 'Daily Performance', href: '/teacher/performance' },
    { label: 'Examinations', href: '/teacher/examinations' },
    { label: 'School Results', href: '/teacher/school-results' },
    { label: 'Timetable', href: '/teacher/timetable' },
    { label: 'Notices', href: '/teacher/notices' },
    { label: 'My Payments', href: '/teacher/payments' },
  ],
  STUDENT: [
    // Student role MUST NOT have any fee or finance links in MVP.
    { label: 'Dashboard', href: '/student/dashboard' },
    { label: 'Profile', href: '/student/profile' },
    { label: 'Attendance', href: '/student/attendance' },
    { label: 'Performance', href: '/student/performance' },
    { label: 'Exam Results', href: '/student/results' },
    { label: 'School Results', href: '/student/school-results' },
    { label: 'Timetable', href: '/student/timetable' },
    { label: 'Notices', href: '/student/notices' },
  ],
  PARENT: [
    { label: 'Dashboard', href: '/parent/dashboard' },
    { label: 'Child Profile', href: '/parent/profile' },
    { label: 'Attendance', href: '/parent/attendance' },
    { label: 'Performance', href: '/parent/performance' },
    { label: 'Exam Results', href: '/parent/exam-results' },
    { label: 'School Results', href: '/parent/school-results' },
    { label: 'Timetable', href: '/parent/timetable' },
    { label: 'Notices', href: '/parent/notices' },
    { label: 'Fee Status (View Only)', href: '/parent/fees' },
  ],
};

/**
 * Return navigation items for a given role name.
 *
 * @param {string | null | undefined} roleName
 * @returns {{ label: string, href: string, children?: { label: string, href: string }[] }[]}
 */
export function getNavItemsForRole(roleName) {
  if (!roleName || typeof roleName !== 'string') {
    return [];
  }
  return Object.hasOwn(ROLE_PORTAL_NAVIGATION, roleName)
    ? ROLE_PORTAL_NAVIGATION[roleName]
    : [];
}

/**
 * Approved Top-5 mobile bottom navigation route order per role.
 */
export const MOBILE_BOTTOM_NAV_HREFS = {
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

/**
 * Optional concise 1-word labels for mobile bottom navigation tabs.
 */
export const MOBILE_LABEL_BY_HREF = {
  '/admin/dashboard': 'Home',
  '/teacher/dashboard': 'Home',
  '/student/dashboard': 'Home',
  '/parent/dashboard': 'Home',
  '/admin/finance': 'Finance',
  '/admin/users': 'Users',
  '/teacher/my-classes': 'Classes',
  '/teacher/examinations': 'Exams',
  '/student/results': 'Results',
  '/parent/exam-results': 'Results',
  '/parent/fees': 'Fees',
};

/**
 * Collect unique non-query child base paths that differ from the parent item href.
 *
 * @param {{ href: string, children?: { href: string }[] }} item
 * @returns {string[]}
 */
function deriveMatchHrefs(item) {
  if (!Array.isArray(item.children) || item.children.length === 0) {
    return [];
  }
  const seen = new Set();
  const matchHrefs = [];
  for (const child of item.children) {
    const baseHref = String(child?.href || '').split('?')[0];
    if (!baseHref || baseHref === item.href || seen.has(baseHref)) {
      continue;
    }
    seen.add(baseHref);
    matchHrefs.push(baseHref);
  }
  return matchHrefs;
}

/**
 * Return Top-5 mobile bottom navigation items for a role in strict configured order.
 * Includes optional `matchHrefs` for grouped items whose children live on distinct base paths.
 *
 * @param {string | null | undefined} roleName
 * @returns {{ label: string, mobileLabel: string, href: string, matchHrefs?: string[] }[]}
 */
export function getBottomNavItemsForRole(roleName) {
  if (!roleName || typeof roleName !== 'string') {
    return [];
  }
  const roleItems = getNavItemsForRole(roleName);
  const bottomHrefs = Object.hasOwn(MOBILE_BOTTOM_NAV_HREFS, roleName)
    ? MOBILE_BOTTOM_NAV_HREFS[roleName]
    : [];
  if (!Array.isArray(roleItems) || !roleItems.length || !bottomHrefs.length) {
    return [];
  }
  const itemByHref = new Map(roleItems.map((item) => [item.href, item]));
  return bottomHrefs
    .map((href) => itemByHref.get(href))
    .filter(Boolean)
    .map((item) => {
      const matchHrefs = deriveMatchHrefs(item);
      return {
        label: item.label,
        mobileLabel: MOBILE_LABEL_BY_HREF[item.href] ?? item.label,
        href: item.href,
        ...(matchHrefs.length > 0 ? { matchHrefs } : {}),
      };
    });
}

/**
 * Return secondary mobile drawer navigation items (zero overlap with bottom nav).
 *
 * @param {string | null | undefined} roleName
 * @returns {{ label: string, href: string, children?: { label: string, href: string }[] }[]}
 */
export function getMobileDrawerItemsForRole(roleName) {
  const roleItems = getNavItemsForRole(roleName);
  if (!Array.isArray(roleItems) || !roleItems.length) {
    return [];
  }
  const bottomHrefs = Object.hasOwn(MOBILE_BOTTOM_NAV_HREFS, roleName)
    ? new Set(MOBILE_BOTTOM_NAV_HREFS[roleName])
    : new Set();
  return roleItems
    .filter((item) => !bottomHrefs.has(item.href))
    .map((item) => ({
      label: item.label,
      href: item.href,
      ...(Array.isArray(item.children) && item.children.length > 0
        ? { children: item.children.map((c) => ({ ...c })) }
        : {}),
    }));
}
