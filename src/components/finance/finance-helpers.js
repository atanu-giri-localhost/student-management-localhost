import { formatDisplayDate, todayIsoDate } from '@/lib/dates/format';

/**
 * Shared pure constants and formatting/lookup helpers for the Admin Finance UI.
 * Contains zero React/JSX so it can be safely imported by any client module or test.
 */

export const FINANCE_TABS = [
  {
    id: 'invoices',
    label: 'Student Fees',
    description: 'Monthly bills, balances, and discounts or fines',
  },
  {
    id: 'payments',
    label: 'Payments',
    description: 'Money received, receipts, and refunds',
  },
  {
    id: 'setup',
    label: 'Fee Rates',
    description: 'Set up fee types, class rates, and custom student rates',
  },
  {
    id: 'teachers',
    label: 'Teacher Salaries',
    description: 'Record monthly teacher payouts and print vouchers',
  },
];

export const VALID_FINANCE_TABS = new Set([
  'invoices',
  'adjustments',
  'payments',
  'setup',
  'teachers',
]);

/**
 * Normalize a raw `?tab=` query parameter into the visible 4-tab state while
 * preserving legacy `?tab=adjustments` links under `Student Fees`.
 *
 * @param {string | null | undefined} rawTab
 * @returns {{ activeTab: 'invoices' | 'payments' | 'setup' | 'teachers', studentFeesView: 'bills' | 'adjustments' }}
 */
export function resolveFinanceTab(rawTab) {
  const normalized = typeof rawTab === 'string' ? rawTab.trim() : '';
  if (normalized === 'adjustments') {
    return { activeTab: 'invoices', studentFeesView: 'adjustments' };
  }
  if (VALID_FINANCE_TABS.has(normalized)) {
    return { activeTab: normalized, studentFeesView: 'bills' };
  }
  return { activeTab: 'invoices', studentFeesView: 'bills' };
}

export const MONTHS = [
  { value: 1, label: 'Jan' },
  { value: 2, label: 'Feb' },
  { value: 3, label: 'Mar' },
  { value: 4, label: 'Apr' },
  { value: 5, label: 'May' },
  { value: 6, label: 'Jun' },
  { value: 7, label: 'Jul' },
  { value: 8, label: 'Aug' },
  { value: 9, label: 'Sep' },
  { value: 10, label: 'Oct' },
  { value: 11, label: 'Nov' },
  { value: 12, label: 'Dec' },
];

export const INVOICE_TYPES = ['COMBINED', 'SEPARATE_COACHING', 'SEPARATE_MESS'];
export const FEE_COMPONENT_CODES = ['COACHING', 'MESS', 'OTHER'];
export const ADJUSTMENT_TYPES = ['WAIVER', 'DISCOUNT', 'LATE_FINE', 'CORRECTION'];

export const INVOICE_STATUS_VARIANTS = {
  PAID: 'success',
  PARTIALLY_PAID: 'warning',
  UNPAID: 'danger',
  OVERDUE: 'danger',
};

export const PAYMENT_STATUS_VARIANTS = {
  POSTED: 'success',
  REVERSED: 'danger',
  VOIDED: 'danger',
};

export const RECEIPT_STATUS_VARIANTS = {
  ISSUED: 'success',
  POSTED: 'success',
  VOIDED: 'danger',
};

export const ADJUSTMENT_TYPE_VARIANTS = {
  WAIVER: 'success',
  DISCOUNT: 'success',
  LATE_FINE: 'danger',
  CORRECTION: 'warning',
};

export const INVOICE_TYPE_VARIANTS = {
  COMBINED: 'info',
  SEPARATE_COACHING: 'primary',
  SEPARATE_MESS: 'warning',
};

export const INVOICE_TYPE_LABELS = {
  COMBINED: 'Combined (Coaching + Mess)',
  SEPARATE_COACHING: 'Coaching Only',
  SEPARATE_MESS: 'Mess Only',
  COACHING_ONLY: 'Coaching Only',
  MESS_ONLY: 'Mess Only',
};

export const ADJUSTMENT_TYPE_LABELS = {
  WAIVER: 'Waiver (Reduces Bill)',
  DISCOUNT: 'Discount (Reduces Bill)',
  LATE_FINE: 'Late Fine (Adds to Bill)',
  CORRECTION: 'Correction',
};

export const INVOICE_STATUS_LABELS = {
  PAID: 'Paid',
  PARTIALLY_PAID: 'Partially Paid',
  UNPAID: 'Unpaid',
  OVERDUE: 'Overdue',
  ISSUED: 'Unpaid',
  VOID: 'Cancelled',
  DRAFT: 'Draft',
};

export const TEXTAREA_CLASSES =
  'w-full rounded-lg border border-fk-border bg-fk-surface px-3 py-2 text-sm text-fk-ink placeholder:text-fk-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50';

export const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

export const FINANCE_MODAL_INPUT_CLASS = 'h-10 sm:h-9';

const PRESERVED_ACRONYMS = new Set(['UPI']);

/**
 * Convert UPPER_SNAKE_CASE or space-delimited enum values to readable Title Case
 * (e.g., `BANK_TRANSFER` -> `Bank Transfer`, `LATE_FINE` -> `Late Fine`, `UPI` -> `UPI`).
 *
 * @param {string | null | undefined} value
 * @returns {string}
 */
export function formatEnumLabel(value) {
  if (value == null || value === '') return '—';
  return (
    String(value)
      .trim()
      .split(/[_\s]+/)
      .filter(Boolean)
      .map((word) => {
        const upper = word.toUpperCase();
        if (PRESERVED_ACRONYMS.has(upper)) return upper;
        const lower = word.toLowerCase();
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join(' ') || '—'
  );
}

/**
 * Look up a plain-English label for a finance enum value, falling back to `formatEnumLabel`.
 *
 * @param {string | null | undefined} value
 * @param {Record<string, string> | null | undefined} map
 * @returns {string}
 */
export function formatFinanceLabel(value, map) {
  if (value == null || value === '') return '—';
  const key = String(value).trim();
  if (!key) return '—';
  if (map) {
    if (Object.hasOwn(map, key)) return map[key];
    const upper = key.toUpperCase();
    if (Object.hasOwn(map, upper)) return map[upper];
  }
  return formatEnumLabel(key);
}

/**
 * Determine whether an invoice is overdue using the server flag when present,
 * otherwise comparing remaining balance and `dueDate` against `todayIso`.
 *
 * @param {{ isOverdue?: boolean, outstandingPaise?: number, status?: string, totalAmountPaise?: number, dueDate?: string | null } | null | undefined} inv
 * @param {string} [todayIso]
 * @returns {boolean}
 */
export function isOverdueInvoice(inv, todayIso = todayIsoDate()) {
  if (!inv) return false;
  if (typeof inv.isOverdue === 'boolean') return inv.isOverdue;
  const outstanding =
    typeof inv.outstandingPaise === 'number'
      ? inv.outstandingPaise
      : inv.status === 'PAID'
        ? 0
        : inv.totalAmountPaise || 0;
  return outstanding > 0 && Boolean(inv.dueDate) && inv.dueDate < todayIso;
}

/**
 * Format a billing year and month into a readable period label (e.g., `Apr 2026`).
 *
 * @param {number | string | null | undefined} year
 * @param {number | string | null | undefined} month
 * @returns {string}
 */
export function formatBillingPeriod(year, month) {
  const m = Number(month);
  const y = year != null && year !== '' ? String(year).trim() : '';
  const entry = MONTHS.find((item) => item.value === m);
  if (entry && y) return `${entry.label} ${y}`;
  if (entry) return entry.label;
  if (Number.isInteger(m) && m >= 1 && m <= 12 && y) return `${String(m).padStart(2, '0')}/${y}`;
  if (y) return y;
  return '—';
}

/**
 * Format an ISO `YYYY-MM-DD` date or ISO timestamp as a short Indian display date (e.g., `24 Nov 2026`).
 *
 * @param {string | null | undefined} val
 * @returns {string}
 */
export function formatDateShort(val) {
  if (!val) return '—';
  const isoDate = String(val).trim().slice(0, 10);
  return formatDisplayDate(isoDate);
}

/**
 * Default invoice due date (`YYYY-MM-10`) for a billing year and month.
 *
 * @param {number | string} year
 * @param {number | string} month
 * @returns {string}
 */
export function defaultDueDateForPeriod(year, month) {
  const m = String(month).padStart(2, '0');
  return `${year}-${m}-10`;
}

function getFromLookup(lookup, id) {
  if (!lookup || !id) return undefined;
  return lookup instanceof Map ? lookup.get(id) : lookup[id];
}

/**
 * Look up a student display label (`Full Name (ADM-...)`), returning `'—'` on miss.
 *
 * @param {Map<string, { fullName?: string, admissionNumber?: string }> | Record<string, { fullName?: string, admissionNumber?: string }>} studentMap
 * @param {string | null | undefined} id
 * @returns {string}
 */
export function lookupStudentLabel(studentMap, id) {
  const st = getFromLookup(studentMap, id);
  if (!st) return '—';
  if (!st.fullName) return st.admissionNumber || '—';
  return st.admissionNumber ? `${st.fullName} (${st.admissionNumber})` : st.fullName;
}

/**
 * Prefer hydrated `studentName` / `admissionNumber` fields from an API row,
 * falling back to a lookup map keyed by `studentId`.
 *
 * @param {{ studentName?: string | null, admissionNumber?: string | null, studentId?: string | null } | null | undefined} row
 * @param {Map<string, { fullName?: string, admissionNumber?: string }> | Record<string, { fullName?: string, admissionNumber?: string }>} [studentMap]
 * @param {string | null | undefined} [fallbackStudentId]
 * @returns {string}
 */
export function resolveStudentDisplay(row, studentMap, fallbackStudentId) {
  const name = typeof row?.studentName === 'string' ? row.studentName.trim() : '';
  const adm = typeof row?.admissionNumber === 'string' ? row.admissionNumber.trim() : '';
  if (name) return adm ? `${name} (${adm})` : name;
  if (adm) return adm;
  return lookupStudentLabel(studentMap, row?.studentId || fallbackStudentId);
}

/**
 * Look up a class display label (`Name - Section`), returning `'—'` on miss.
 *
 * @param {Map<string, { name?: string, section?: string | null }> | Record<string, { name?: string, section?: string | null }>} classMap
 * @param {string | null | undefined} id
 * @returns {string}
 */
export function lookupClassLabel(classMap, id) {
  const c = getFromLookup(classMap, id);
  if (!c?.name) return '—';
  return `${c.name}${c.section ? ` - ${c.section}` : ''}`;
}

/**
 * Look up an academic session name, returning `'—'` on miss.
 *
 * @param {Map<string, { name?: string }> | Record<string, { name?: string }>} sessionMap
 * @param {string | null | undefined} id
 * @returns {string}
 */
export function lookupSessionLabel(sessionMap, id) {
  return getFromLookup(sessionMap, id)?.name || '—';
}

/**
 * Look up a fee component display label (`Name (CODE)`), returning `'—'` on miss.
 *
 * @param {Map<string, { name?: string, code?: string }> | Record<string, { name?: string, code?: string }>} componentMap
 * @param {string | null | undefined} id
 * @returns {string}
 */
export function lookupComponentLabel(componentMap, id) {
  const comp = getFromLookup(componentMap, id);
  if (!comp) return '—';
  if (comp.name && comp.code) return `${comp.name} (${comp.code})`;
  return comp.name || comp.code || '—';
}

/**
 * Look up an invoice number, returning `'—'` on miss.
 *
 * @param {Map<string, { invoiceNumber?: string }> | Record<string, { invoiceNumber?: string }>} invoiceMap
 * @param {string | null | undefined} id
 * @returns {string}
 */
export function lookupInvoiceNumber(invoiceMap, id) {
  return getFromLookup(invoiceMap, id)?.invoiceNumber || '—';
}
