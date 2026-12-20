/**
 * Shared constants, query builders, formatters, and lookup helpers for the
 * admin reporting tabs under `/admin/reports`.
 */

export const REPORT_TABS = [
  {
    id: 'students',
    label: 'Students',
    endpoint: '/api/v1/reports/students',
    description: 'Student roster with lifecycle, session, and class filters.',
  },
  {
    id: 'attendance',
    label: 'Attendance',
    endpoint: '/api/v1/reports/attendance',
    description: 'Daily or period attendance summaries by enrollment.',
  },
  {
    id: 'examinations',
    label: 'Examinations',
    endpoint: '/api/v1/reports/examinations',
    description: 'Scheduled and published examinations by session and type.',
  },
  {
    id: 'collection',
    label: 'Fee Collection',
    endpoint: '/api/v1/reports/fees/collection',
    description: 'Posted and reversed fee payments by method and date range.',
  },
  {
    id: 'outstanding',
    label: 'Fee Outstanding',
    endpoint: '/api/v1/reports/fees/outstanding',
    description: 'Unpaid, partially paid, and overdue fee invoices.',
  },
];

export const VALID_REPORT_TABS = new Set(REPORT_TABS.map((tab) => tab.id));

export const LIFECYCLE_STATUSES = ['ACTIVE', 'INACTIVE', 'ALUMNI', 'LEFT'];
export const REGISTER_TYPES = ['DAILY', 'PERIOD'];
export const EXAM_TYPES = ['UNIT_TEST', 'MONTHLY_TEST', 'HALF_YEARLY', 'FINAL'];
export const PAYMENT_STATUSES = ['POSTED', 'REVERSED'];
export const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER'];
export const INVOICE_STATUSES = ['UNPAID', 'PARTIALLY_PAID', 'PAID'];

export const MONTHS = [
  { value: '1', label: 'Jan' },
  { value: '2', label: 'Feb' },
  { value: '3', label: 'Mar' },
  { value: '4', label: 'Apr' },
  { value: '5', label: 'May' },
  { value: '6', label: 'Jun' },
  { value: '7', label: 'Jul' },
  { value: '8', label: 'Aug' },
  { value: '9', label: 'Sep' },
  { value: '10', label: 'Oct' },
  { value: '11', label: 'Nov' },
  { value: '12', label: 'Dec' },
];

export const LIFECYCLE_STATUS_VARIANTS = {
  ACTIVE: 'success',
  LEFT: 'danger',
  INACTIVE: 'default',
  ALUMNI: 'default',
};

export const PAYMENT_STATUS_VARIANTS = {
  POSTED: 'success',
  REVERSED: 'danger',
};

export const INVOICE_STATUS_VARIANTS = {
  PAID: 'success',
  PARTIALLY_PAID: 'warning',
  UNPAID: 'danger',
  OVERDUE: 'danger',
};

/**
 * Look up a `Badge` variant safely from a status map.
 *
 * @param {Record<string, string>} map
 * @param {string | undefined | null} key
 * @returns {string}
 */
export function getBadgeVariant(map, key) {
  return (key && map[key]) || 'default';
}

/**
 * Convert an uppercase underscore enum value (e.g. `PARTIALLY_PAID`) to
 * human-readable Title Case (`Partially Paid`).
 *
 * @param {string | undefined | null} value
 * @returns {string}
 */
export function formatEnumLabel(value) {
  if (!value) return '—';
  return String(value)
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Build a CSV download href preserving all non-empty active filters.
 *
 * @param {string} endpoint
 * @param {Record<string, string | number | boolean | undefined | null>} filters
 * @returns {string}
 */
export function buildCsvHref(endpoint, filters) {
  const params = new URLSearchParams();
  params.set('format', 'csv');
  for (const [key, value] of Object.entries(filters)) {
    if (key === 'format') continue;
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      params.set(key, String(value).trim());
    }
  }
  return `${endpoint}?${params.toString()}`;
}

/**
 * Build a paginated JSON query URL with non-empty filter values.
 *
 * @param {string} endpoint
 * @param {{ page: number, pageSize: number }} pagination
 * @param {Record<string, string | number | boolean | undefined | null>} filters
 * @returns {string}
 */
export function buildReportListUrl(endpoint, { page, pageSize }, filters) {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      params.set(key, String(value).trim());
    }
  }
  return `${endpoint}?${params.toString()}`;
}

/**
 * Count active user-applied filters excluding `format` and default values.
 *
 * @param {Record<string, unknown>} filters
 * @param {Record<string, unknown>} [defaults]
 * @returns {number}
 */
export function countActiveFilters(filters, defaults = {}) {
  let count = 0;
  for (const [key, value] of Object.entries(filters)) {
    if (key === 'format') continue;
    const trimmed = value === undefined || value === null ? '' : String(value).trim();
    const defaultVal = defaults[key] === undefined || defaults[key] === null ? '' : String(defaults[key]).trim();
    if (trimmed !== '' && trimmed !== defaultVal) {
      count += 1;
    }
  }
  return count;
}

/**
 * Resolve an academic session label cleanly without falling back to raw UUIDs.
 *
 * @param {Map<string, { name?: string }>} sessionMap
 * @param {string | undefined | null} id
 * @param {boolean} [isLoading]
 * @returns {string}
 */
export function lookupSessionLabel(sessionMap, id, isLoading = false) {
  if (!id) return '—';
  const session = sessionMap.get(id);
  if (session?.name) return session.name;
  return isLoading ? 'Loading…' : '—';
}

/**
 * Resolve a class label cleanly without falling back to raw UUIDs.
 *
 * @param {Map<string, { name?: string, section?: string }>} classMap
 * @param {string | undefined | null} id
 * @param {boolean} [isLoading]
 * @returns {string}
 */
export function lookupClassLabel(classMap, id, isLoading = false) {
  if (!id) return '—';
  const cls = classMap.get(id);
  if (cls?.name) return `${cls.name}${cls.section ? ` - ${cls.section}` : ''}`;
  return isLoading ? 'Loading…' : '—';
}

/**
 * Resolve a student label and link eligibility cleanly without raw UUIDs.
 *
 * @param {Map<string, { id?: string, fullName?: string, admissionNumber?: string }>} studentMap
 * @param {string | undefined | null} id
 * @param {boolean} [isLoading]
 * @returns {{ label: string, canLink: boolean }}
 */
export function lookupStudentDisplay(studentMap, id, isLoading = false) {
  if (!id) return { label: '—', canLink: false };
  const student = studentMap.get(id);
  if (student?.fullName) {
    const suffix = student.admissionNumber ? ` (${student.admissionNumber})` : '';
    return { label: `${student.fullName}${suffix}`, canLink: Boolean(student.id || id) };
  }
  return { label: isLoading ? 'Loading…' : '—', canLink: false };
}

/**
 * Resolve an enrollment row to a display label and optional student detail ID.
 *
 * @param {Map<string, { studentId?: string, classId?: string, rollNumber?: string }>} enrollmentMap
 * @param {Map<string, { id?: string, fullName?: string, admissionNumber?: string }>} studentMap
 * @param {Map<string, { name?: string, section?: string }>} classMap
 * @param {string | undefined | null} enrollmentId
 * @param {boolean} [isLoading]
 * @returns {{ label: string, studentId: string | null }}
 */
export function lookupEnrollmentDisplay(
  enrollmentMap,
  studentMap,
  classMap,
  enrollmentId,
  isLoading = false
) {
  if (!enrollmentId) return { label: '—', studentId: null };
  const enr = enrollmentMap.get(enrollmentId);
  if (enr) {
    const student = enr.studentId ? studentMap.get(enr.studentId) : null;
    if (student?.fullName) {
      const suffix = student.admissionNumber ? ` (${student.admissionNumber})` : '';
      return { label: `${student.fullName}${suffix}`, studentId: enr.studentId || student.id || null };
    }
    const cls = enr.classId ? classMap.get(enr.classId) : null;
    if (cls?.name) {
      const clsName = `${cls.name}${cls.section ? ` - ${cls.section}` : ''}`;
      return {
        label: enr.rollNumber ? `${clsName} · Roll ${enr.rollNumber}` : clsName,
        studentId: enr.studentId || null,
      };
    }
  }
  return { label: isLoading ? 'Loading…' : '—', studentId: null };
}
