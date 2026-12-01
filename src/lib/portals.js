/**
 * Presentation metadata for the five role portals.
 *
 * UI navigation is never an authorization boundary; server-side RBAC remains
 * the source of truth for every protected operation.
 */
export const PORTALS = [
  {
    key: 'super_admin',
    label: 'Super Admin',
    title: 'Super Administrator',
    description: 'Full institutional access including user management and settings.',
    loginDescription: 'Manage users, roles, sessions and all institutional settings.',
    icon: 'admin',
    href: '/login?portal=super_admin',
    accent: {
      icon: 'bg-fk-blue/10 text-fk-blue  ',
      tabActive: 'border-fk-blue bg-fk-blue/10 text-fk-blue-hover   ',
      accentIcon: 'bg-fk-blue/10 text-fk-blue',
    },
  },
  {
    key: 'admin',
    label: 'Admin',
    title: 'Administrator',
    description: 'Students, staff, academics and fees.',
    loginDescription: 'Manage student records, academic setup, attendance and fees.',
    icon: 'admin',
    href: '/login?portal=admin',
    accent: {
      icon: 'bg-fk-blue/10 text-fk-blue  ',
      tabActive: 'border-fk-blue bg-fk-blue/10 text-fk-blue-hover   ',
      accentIcon: 'bg-fk-blue/10 text-fk-blue',
    },
  },
  {
    key: 'teacher',
    label: 'Teacher',
    title: 'Teacher',
    description: 'Assigned classes, attendance and marks.',
    loginDescription: 'Access your assigned classes, attendance registers and marks.',
    icon: 'teacher',
    href: '/login?portal=teacher',
    accent: {
      icon: 'bg-fk-blue/10 text-fk-blue  ',
      tabActive: 'border-fk-blue bg-fk-blue/10 text-fk-blue-hover   ',
      accentIcon: 'bg-fk-blue/10 text-fk-blue',
    },
  },
  {
    key: 'parent',
    label: 'Parent',
    title: 'Parent',
    description: "Your child's progress and fee receipts.",
    loginDescription: "View your children's attendance, results and fee receipts.",
    icon: 'parent',
    href: '/login?portal=parent',
    accent: {
      icon: 'bg-fk-blue/10 text-fk-blue  ',
      tabActive: 'border-fk-blue bg-fk-blue/10 text-fk-blue-hover   ',
      accentIcon: 'bg-fk-blue/10 text-fk-blue',
    },
  },
  {
    key: 'student',
    label: 'Student',
    title: 'Student',
    description: 'Timetable, attendance and exam results.',
    loginDescription: 'View your timetable, attendance, performance and results.',
    icon: 'student',
    href: '/login?portal=student',
    accent: {
      icon: 'bg-fk-blue/10 text-fk-blue  ',
      tabActive: 'border-fk-blue bg-fk-blue/10 text-fk-blue-hover   ',
      accentIcon: 'bg-fk-blue/10 text-fk-blue',
    },
  },
];

const PORTALS_BY_KEY = Object.fromEntries(PORTALS.map((portal) => [portal.key, portal]));

/**
 * Look up a portal by its URL key.
 *
 * @param {string | null | undefined} key
 * @returns {(typeof PORTALS)[number] | null}
 */
export function getPortalByKey(key) {
  if (typeof key !== 'string') {
    return null;
  }
  return PORTALS_BY_KEY[key] ?? null;
}

export const CANONICAL_ROLE_ORDER = ['SUPER_ADMIN', 'COACHING_ADMIN', 'TEACHER', 'PARENT', 'STUDENT'];

const PORTAL_PRIMARY_ROLE = {
  super_admin: 'SUPER_ADMIN',
  admin: 'COACHING_ADMIN',
  teacher: 'TEACHER',
  parent: 'PARENT',
  student: 'STUDENT',
};

const ROLE_PORTAL_KEYS = {
  SUPER_ADMIN: 'super_admin',
  COACHING_ADMIN: 'admin',
  TEACHER: 'teacher',
  PARENT: 'parent',
  STUDENT: 'student',
};

const ROLE_DASHBOARD_PATHS = {
  SUPER_ADMIN: '/admin/dashboard',
  COACHING_ADMIN: '/admin/dashboard',
  TEACHER: '/teacher/dashboard',
  STUDENT: '/student/dashboard',
  PARENT: '/parent/dashboard',
};

/**
 * Deduplicate and sort role names into deterministic canonical order (`CANONICAL_ROLE_ORDER`).
 * Unknown roles are preserved deterministically after canonical roles.
 *
 * @param {string[] | Iterable<string> | null | undefined} roles
 * @returns {string[]}
 */
export function sortRolesCanonically(roles) {
  if (!roles) return [];
  const unique = Array.from(new Set(Array.from(roles).filter((r) => typeof r === 'string' && r.length > 0)));
  return unique.sort((a, b) => {
    const idxA = CANONICAL_ROLE_ORDER.indexOf(a);
    const idxB = CANONICAL_ROLE_ORDER.indexOf(b);
    const rankA = idxA === -1 ? Number.MAX_SAFE_INTEGER : idxA;
    const rankB = idxB === -1 ? Number.MAX_SAFE_INTEGER : idxB;
    if (rankA !== rankB) return rankA - rankB;
    return a.localeCompare(b);
  });
}

/**
 * Resolve the effective role for a requested portal key given a user's assigned roles.
 * Returns `null` if the portal key is invalid or the user does not hold a matching role.
 *
 * @param {string | null | undefined} portalKey
 * @param {string[] | null | undefined} assignedRoles
 * @returns {string | null}
 */
export function resolveRoleForPortal(portalKey, assignedRoles) {
  if (typeof portalKey !== 'string') {
    return null;
  }
  const roleSet = new Set(Array.isArray(assignedRoles) ? assignedRoles : []);

  switch (portalKey) {
    case 'super_admin':
      return roleSet.has('SUPER_ADMIN') ? 'SUPER_ADMIN' : null;
    case 'admin':
      if (roleSet.has('COACHING_ADMIN')) return 'COACHING_ADMIN';
      if (roleSet.has('SUPER_ADMIN')) return 'SUPER_ADMIN';
      return null;
    case 'teacher':
      return roleSet.has('TEACHER') ? 'TEACHER' : null;
    case 'parent':
      return roleSet.has('PARENT') ? 'PARENT' : null;
    case 'student':
      return roleSet.has('STUDENT') ? 'STUDENT' : null;
    default:
      return null;
  }
}

/**
 * Map a canonical role name to its corresponding portal URL key.
 *
 * @param {string | null | undefined} roleName
 * @returns {string | null}
 */
export function getPortalKeyForRole(roleName) {
  if (typeof roleName !== 'string') {
    return null;
  }
  return ROLE_PORTAL_KEYS[roleName] ?? null;
}

/**
 * Resolve the dashboard path for a single canonical role name.
 *
 * @param {string | null | undefined} roleName
 * @returns {string}
 */
export function getDashboardPathForRole(roleName) {
  if (typeof roleName !== 'string') {
    return '/dashboard';
  }
  return ROLE_DASHBOARD_PATHS[roleName] ?? '/dashboard';
}

/**
 * Return the list of `PORTALS` entries corresponding directly to the user's assigned roles
 * (avoiding duplicate Admin entries unless the user holds both `SUPER_ADMIN` and `COACHING_ADMIN`).
 *
 * @param {string[] | null | undefined} assignedRoles
 * @returns {(typeof PORTALS)[number][]}
 */
export function getAvailablePortalsForRoles(assignedRoles) {
  const roleSet = new Set(Array.isArray(assignedRoles) ? assignedRoles : []);
  return PORTALS.filter((portal) => roleSet.has(PORTAL_PRIMARY_ROLE[portal.key]));
}

/**
 * Resolve the primary portal dashboard path for a list of user roles.
 *
 * @param {string[] | undefined} roles
 * @returns {string}
 */
export function getDashboardPathForRoles(roles) {
  if (Array.isArray(roles)) {
    for (const role of roles) {
      if (ROLE_DASHBOARD_PATHS[role]) {
        return ROLE_DASHBOARD_PATHS[role];
      }
    }
  }
  return '/dashboard';
}

/**
 * Check whether a hydrated session carries at least one of the allowed roles in its active scope.
 *
 * @param {{ roles?: string[] } | null | undefined} sessionData
 * @param {string[]} allowedRoles
 * @returns {boolean}
 */
export function hasAnyRole(sessionData, allowedRoles) {
  const roles = Array.isArray(sessionData?.roles) ? sessionData.roles : [];
  return allowedRoles.some((role) => roles.includes(role));
}

/**
 * Check whether a hydrated session holds at least one of the allowed roles across all assigned roles.
 *
 * @param {{ assignedRoles?: string[], roles?: string[] } | null | undefined} sessionData
 * @param {string[]} allowedRoles
 * @returns {boolean}
 */
export function hasAssignedRole(sessionData, allowedRoles) {
  const roles = Array.isArray(sessionData?.assignedRoles)
    ? sessionData.assignedRoles
    : Array.isArray(sessionData?.roles)
      ? sessionData.roles
      : [];
  return allowedRoles.some((role) => roles.includes(role));
}

/**
 * Return the human-friendly display name for the current portal session,
 * falling back to the normalized phone number when a profile name is absent.
 *
 * @param {{ user?: { fullName?: string | null, phoneNormalized?: string | null } } | null | undefined} sessionData
 * @returns {string}
 */
export function getSessionDisplayName(sessionData) {
  return sessionData?.user?.fullName || sessionData?.user?.phoneNormalized || '';
}