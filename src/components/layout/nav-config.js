/**
 * Presentation-only role navigation links matching FRONTEND_AND_UI_SPEC.
 * Note: UI navigation is never an authorization boundary; server RBAC enforces all routes.
 */

export const ROLE_PORTAL_NAVIGATION = {
  SUPER_ADMIN: [
    { label: 'Dashboard', href: '/admin/dashboard' },
    { label: 'Students', href: '/admin/students' },
    { label: 'Parents', href: '/admin/parents' },
    { label: 'Teachers', href: '/admin/teachers' },
    { label: 'Academics', href: '/admin/academics', subItems: [
      { id: 'sessions', label: 'Academic Sessions', href: '/admin/academics?tab=sessions' },
      { id: 'classes', label: 'Classes', href: '/admin/academics?tab=classes' },
      { id: 'subjects', label: 'Subjects', href: '/admin/academics?tab=subjects' },
    ] },
    { label: 'Attendance', href: '/admin/attendance', subItems: [
      { id: 'daily', label: 'Daily Registers', href: '/admin/attendance?tab=daily' },
      { id: 'period', label: 'Period Registers', href: '/admin/attendance?tab=period' },
      { id: 'summary', label: 'Attendance Summary', href: '/admin/attendance?tab=summary' },
      { id: 'corrections', label: 'Audit Corrections', href: '/admin/attendance?tab=corrections' },
    ] },
    { label: 'Teacher Attendance', href: '/admin/teacher-attendance' },
    { label: 'Examinations', href: '/admin/examinations', subItems: [
      { id: 'exams', label: 'Examinations', href: '/admin/examinations?tab=exams' },
      { id: 'marks', label: 'Exam Subjects & Marks', href: '/admin/examinations?tab=marks' },
      { id: 'results', label: 'Class Results & Report Cards', href: '/admin/examinations?tab=results' },
      { id: 'scales', label: 'Grading Scales & Daily Performance', href: '/admin/examinations?tab=scales' },
    ] },
    { label: 'Timetable', href: '/admin/timetable', subItems: [
      { id: 'matrix', label: 'Weekly Matrix & Slots', href: '/admin/timetable?tab=matrix' },
      { id: 'rooms', label: 'Rooms Catalog', href: '/admin/timetable?tab=rooms' },
      { id: 'calendar', label: 'Academic Calendar & Holidays', href: '/admin/timetable?tab=calendar' },
    ] },
    { label: 'Finance & Mess Fees', href: '/admin/finance', subItems: [
      { id: 'invoices', label: 'Invoices & Billing', href: '/admin/finance?tab=invoices' },
      { id: 'payments', label: 'Payments, Receipts & Reversals', href: '/admin/finance?tab=payments' },
      { id: 'adjustments', label: 'Fee Adjustments', href: '/admin/finance?tab=adjustments' },
      { id: 'setup', label: 'Fee Setup, Overrides & Balances', href: '/admin/finance?tab=setup' },
    ] },
    { label: 'Reports', href: '/admin/reports' },
    { label: 'Users & Admins', href: '/admin/users' },
    { label: 'Settings', href: '/admin/settings' },
  ],
  COACHING_ADMIN: [
    { label: 'Dashboard', href: '/admin/dashboard' },
    { label: 'Students', href: '/admin/students' },
    { label: 'Parents', href: '/admin/parents' },
    { label: 'Teachers', href: '/admin/teachers' },
    { label: 'Academics', href: '/admin/academics', subItems: [
      { id: 'sessions', label: 'Academic Sessions', href: '/admin/academics?tab=sessions' },
      { id: 'classes', label: 'Classes', href: '/admin/academics?tab=classes' },
      { id: 'subjects', label: 'Subjects', href: '/admin/academics?tab=subjects' },
    ] },
    { label: 'Attendance', href: '/admin/attendance', subItems: [
      { id: 'daily', label: 'Daily Registers', href: '/admin/attendance?tab=daily' },
      { id: 'period', label: 'Period Registers', href: '/admin/attendance?tab=period' },
      { id: 'summary', label: 'Attendance Summary', href: '/admin/attendance?tab=summary' },
      { id: 'corrections', label: 'Audit Corrections', href: '/admin/attendance?tab=corrections' },
    ] },
    { label: 'Teacher Attendance', href: '/admin/teacher-attendance' },
    { label: 'Examinations', href: '/admin/examinations', subItems: [
      { id: 'exams', label: 'Examinations', href: '/admin/examinations?tab=exams' },
      { id: 'marks', label: 'Exam Subjects & Marks', href: '/admin/examinations?tab=marks' },
      { id: 'results', label: 'Class Results & Report Cards', href: '/admin/examinations?tab=results' },
      { id: 'scales', label: 'Grading Scales & Daily Performance', href: '/admin/examinations?tab=scales' },
    ] },
    { label: 'Timetable', href: '/admin/timetable', subItems: [
      { id: 'matrix', label: 'Weekly Matrix & Slots', href: '/admin/timetable?tab=matrix' },
      { id: 'rooms', label: 'Rooms Catalog', href: '/admin/timetable?tab=rooms' },
      { id: 'calendar', label: 'Academic Calendar & Holidays', href: '/admin/timetable?tab=calendar' },
    ] },
    { label: 'Finance & Mess Fees', href: '/admin/finance', subItems: [
      { id: 'invoices', label: 'Invoices & Billing', href: '/admin/finance?tab=invoices' },
      { id: 'payments', label: 'Payments, Receipts & Reversals', href: '/admin/finance?tab=payments' },
      { id: 'adjustments', label: 'Fee Adjustments', href: '/admin/finance?tab=adjustments' },
      { id: 'setup', label: 'Fee Setup, Overrides & Balances', href: '/admin/finance?tab=setup' },
    ] },
    { label: 'Reports', href: '/admin/reports' },
    { label: 'Settings', href: '/admin/settings' },
  ],
  TEACHER: [
    { label: 'Dashboard', href: '/teacher/dashboard' },
    { label: 'My Classes', href: '/teacher/my-classes' },
    { label: 'Attendance', href: '/teacher/attendance' },
    { label: 'Daily Performance', href: '/teacher/performance' },
    { label: 'Examinations', href: '/teacher/examinations' },
    { label: 'Timetable', href: '/teacher/timetable' },
    { label: 'My Payments', href: '/teacher/payments' },
  ],
  STUDENT: [
    // Student role MUST NOT have any fee or finance links in MVP.
    { label: 'Dashboard', href: '/student/dashboard' },
    { label: 'Profile', href: '/student/profile' },
    { label: 'Attendance', href: '/student/attendance' },
    { label: 'Performance', href: '/student/performance' },
    { label: 'Exam Results', href: '/student/results' },
    { label: 'Timetable', href: '/student/timetable' },
  ],
  PARENT: [
    { label: 'Dashboard', href: '/parent/dashboard' },
    { label: 'Child Profile', href: '/parent/profile' },
    { label: 'Attendance', href: '/parent/attendance' },
    { label: 'Performance', href: '/parent/performance' },
    { label: 'Exam Results', href: '/parent/exam-results' },
    { label: 'Timetable', href: '/parent/timetable' },
    { label: 'Fee Status (View Only)', href: '/parent/fees' },
  ],
};

/**
 * Return navigation items for a given role name.
 *
 * @param {string | null | undefined} roleName
 * @returns {{ label: string, href: string }[]}
 */
export function getNavItemsForRole(roleName) {
  if (!roleName || typeof roleName !== 'string') {
    return [];
  }
  return ROLE_PORTAL_NAVIGATION[roleName] ?? [];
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
 * Return Top-5 mobile bottom navigation items for a role in strict configured order.
 *
 * @param {string | null | undefined} roleName
 * @returns {{ label: string, mobileLabel: string, href: string }[]}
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
    .map((item) => ({
      label: item.label,
      mobileLabel: MOBILE_LABEL_BY_HREF[item.href] ?? item.label,
      href: item.href,
    }));
}

/**
 * Return secondary mobile drawer navigation items (zero overlap with bottom nav).
 *
 * @param {string | null | undefined} roleName
 * @returns {{ label: string, href: string }[]}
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
    .map((item) => ({ label: item.label, href: item.href }));
}
