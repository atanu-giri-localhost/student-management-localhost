/**
 * Pure presentation and form-default helpers for the Admin Academics UI.
 * Zero external dependencies — relies solely on the JavaScript standard library.
 */

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const SESSION_NAME_PATTERN = /^(\d{4})\s*-\s*(\d{4})$/;
const MAX_SECTION_LENGTH = 50;
const MAX_SUBJECT_CODE_LENGTH = 40;
const MAX_DERIVED_BASE_CODE_LENGTH = 8;

const READABLE_DATE_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * Common coaching/school subject presets for quick-add chips and code lookup.
 *
 * @type {{ name: string, code: string }[]}
 */
export const COMMON_SUBJECT_PRESETS = [
  { name: 'Mathematics', code: 'MATH' },
  { name: 'Science', code: 'SCI' },
  { name: 'Physics', code: 'PHYS' },
  { name: 'Chemistry', code: 'CHEM' },
  { name: 'Biology', code: 'BIO' },
  { name: 'English', code: 'ENG' },
  { name: 'Hindi', code: 'HIN' },
  { name: 'Social Science', code: 'SST' },
  { name: 'Computer Science', code: 'CS' },
];

const PRESET_CODE_BY_NORMALIZED_NAME = new Map(
  COMMON_SUBJECT_PRESETS.map((preset) => [preset.name.toLowerCase(), preset.code])
);

/**
 * Parse a `YYYY-MM-DD` calendar date strictly in UTC without month/day rollover.
 *
 * @param {string | null | undefined} value
 * @returns {Date | null}
 */
function parseIsoDateUtc(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const match = ISO_DATE_PATTERN.exec(value.trim());
  if (!match) {
    return null;
  }
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (year < 100) {
    utcDate.setUTCFullYear(year);
  }
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }
  return utcDate;
}

/**
 * Suggest the default `YYYY-YYYY` academic session name for a given UTC date.
 * From March (`getUTCMonth() >= 2`) onward in year `y`, suggests `y-(y+1)`;
 * in January or February, suggests `(y-1)-y`.
 *
 * @param {Date} [now]
 * @returns {string}
 */
export function suggestDefaultSessionName(now = new Date()) {
  const date = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const year = date.getUTCFullYear();
  const startYear = date.getUTCMonth() >= 2 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

/**
 * Derive standard Indian April–March session dates from a `YYYY-YYYY` session name.
 * Returns `null` if the name does not match consecutive `YYYY-YYYY` years.
 *
 * @param {string | null | undefined} name
 * @returns {{ startDate: string, endDate: string } | null}
 */
export function deriveSessionDatesFromName(name) {
  if (typeof name !== 'string') {
    return null;
  }
  const match = SESSION_NAME_PATTERN.exec(name.trim());
  if (!match) {
    return null;
  }
  const start = match[1];
  const end = match[2];
  if (Number(end) !== Number(start) + 1) {
    return null;
  }
  return {
    startDate: `${start}-04-01`,
    endDate: `${end}-03-31`,
  };
}

/**
 * Format an ISO `YYYY-MM-DD` start/end date pair into `'1 Apr 2026 – 31 Mar 2027'`.
 * Falls back cleanly to `'—'` if either date is missing or invalid.
 *
 * @param {string | null | undefined} startDate
 * @param {string | null | undefined} endDate
 * @returns {string}
 */
export function formatReadableDateRange(startDate, endDate) {
  const startUtc = parseIsoDateUtc(startDate);
  const endUtc = parseIsoDateUtc(endDate);
  if (!startUtc || !endUtc) {
    return '—';
  }
  return `${READABLE_DATE_FORMATTER.format(startUtc)} – ${READABLE_DATE_FORMATTER.format(endUtc)}`;
}

/**
 * Infer a numeric grade level (`'1'`..`'100'`) from a class or batch name.
 * Ignores numbers outside `1..100` (such as `'Batch 2026'`), returning `''` if none match.
 *
 * @param {string | null | undefined} name
 * @returns {string}
 */
export function inferGradeLevelFromName(name) {
  if (typeof name !== 'string') {
    return '';
  }
  for (const match of name.matchAll(/\d+/g)) {
    const parsed = Number.parseInt(match[0], 10);
    if (parsed >= 1 && parsed <= 100) {
      return String(parsed);
    }
  }
  return '';
}

/**
 * Parse a comma-separated list of section labels into trimmed, deduplicated tokens
 * capped to 50 characters each. Returns `[null]` when no non-empty sections exist.
 *
 * @param {string | null | undefined} rawInput
 * @returns {(string | null)[]}
 */
export function parseSectionList(rawInput) {
  if (typeof rawInput !== 'string') {
    return [null];
  }
  const seen = new Set();
  const sections = [];

  for (const token of rawInput.split(',')) {
    const cleaned = token.trim().slice(0, MAX_SECTION_LENGTH).trim();
    if (!cleaned) {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    sections.push(cleaned);
  }

  return sections.length > 0 ? sections : [null];
}

/**
 * Suggest a unique uppercase alphanumeric subject code from a subject name.
 * Checks `COMMON_SUBJECT_PRESETS` first (case-insensitive), then derives a short
 * uppercase code (`<= 8` chars) and resolves collisions against `existingCodes`
 * by appending `2`, `3`, ... (capped to 40 chars). Returns `''` if no alphanumeric
 * characters are present.
 *
 * @param {string | null | undefined} name
 * @param {Iterable<string> | null | undefined} [existingCodes]
 * @returns {string}
 */
export function suggestSubjectCode(name, existingCodes = []) {
  if (typeof name !== 'string') {
    return '';
  }
  const normalizedName = name.trim().replace(/\s+/g, ' ');
  if (!normalizedName) {
    return '';
  }

  const presetCode = PRESET_CODE_BY_NORMALIZED_NAME.get(normalizedName.toLowerCase());
  let baseCode = presetCode ?? '';

  if (!baseCode) {
    const words = normalizedName.split(/[^a-zA-Z0-9]+/).filter(Boolean);
    if (words.length === 0) {
      return '';
    }
    if (words.length === 1) {
      baseCode = words[0].slice(0, 4).toUpperCase();
    } else {
      baseCode = words
        .map((word) => word[0])
        .join('')
        .toUpperCase()
        .slice(0, MAX_DERIVED_BASE_CODE_LENGTH);
    }
  }

  if (!baseCode) {
    return '';
  }

  const takenCodes = new Set();
  if (existingCodes) {
    for (const code of existingCodes) {
      if (typeof code === 'string' && code.trim()) {
        takenCodes.add(code.trim().toUpperCase());
      }
    }
  }

  const cappedBase = baseCode.slice(0, MAX_SUBJECT_CODE_LENGTH);
  if (!takenCodes.has(cappedBase)) {
    return cappedBase;
  }

  let suffix = 2;
  while (true) {
    const suffixText = String(suffix);
    const maxPrefixLen = Math.max(0, MAX_SUBJECT_CODE_LENGTH - suffixText.length);
    const candidate = `${cappedBase.slice(0, maxPrefixLen)}${suffixText}`;
    if (!takenCodes.has(candidate)) {
      return candidate;
    }
    suffix += 1;
  }
}

const VALID_ACADEMICS_TABS = new Set(['sessions', 'classes', 'curriculum']);

/**
 * Format a class object as `Name - Section`, or just `Name` when section is absent.
 * Returns `''` when `cls` or `cls.name` is missing.
 *
 * @param {{ name?: string | null, section?: string | null } | null | undefined} cls
 * @returns {string}
 */
export function formatClassDisplayName(cls) {
  if (!cls || typeof cls.name !== 'string') {
    return '';
  }
  const name = cls.name.trim();
  if (!name) {
    return '';
  }
  const section = typeof cls.section === 'string' ? cls.section.trim() : '';
  return section ? `${name} - ${section}` : name;
}

/**
 * Resolve the active Admin Academics tab from a raw query param and active-session state.
 *
 * @param {string | null | undefined} rawTab
 * @param {boolean} [hasActiveSession]
 * @returns {'sessions' | 'classes' | 'curriculum'}
 */
export function resolveDefaultAcademicsTab(rawTab, hasActiveSession = false) {
  if (typeof rawTab === 'string' && VALID_ACADEMICS_TABS.has(rawTab)) {
    return rawTab;
  }
  return hasActiveSession ? 'classes' : 'sessions';
}

/**
 * Summarize class subject and teacher assignments into deduplicated counts and class teachers.
 *
 * @param {Array<{ subjectId?: string | null }>} [classSubjects]
 * @param {Array<{ teacherProfileId?: string | null, teacherName?: string | null, responsibilityCategory?: string | null }>} [teacherAssignments]
 * @returns {{ subjectCount: number, teacherCount: number, classTeachers: Array<{ teacherProfileId: string, teacherName: string }> }}
 */
export function summarizeClassAssignments(classSubjects = [], teacherAssignments = []) {
  const subjectIds = new Set();
  if (Array.isArray(classSubjects)) {
    for (const row of classSubjects) {
      if (row && row.subjectId) {
        subjectIds.add(row.subjectId);
      }
    }
  }

  const teacherIds = new Set();
  const classTeacherIds = new Set();
  const classTeachers = [];
  if (Array.isArray(teacherAssignments)) {
    for (const row of teacherAssignments) {
      if (!row || !row.teacherProfileId) {
        continue;
      }
      teacherIds.add(row.teacherProfileId);
      if (row.responsibilityCategory === 'CLASS_TEACHER' && !classTeacherIds.has(row.teacherProfileId)) {
        classTeacherIds.add(row.teacherProfileId);
        classTeachers.push({
          teacherProfileId: row.teacherProfileId,
          teacherName: typeof row.teacherName === 'string' ? row.teacherName : '',
        });
      }
    }
  }

  return {
    subjectCount: subjectIds.size,
    teacherCount: teacherIds.size,
    classTeachers,
  };
}

/**
 * Group unique `CLASS_TEACHER` assignments by `classId`.
 *
 * @param {Array<{ classId?: string | null, teacherProfileId?: string | null, teacherName?: string | null, responsibilityCategory?: string | null }>} [teacherAssignments]
 * @returns {Map<string, Array<{ teacherProfileId: string, teacherName: string }>>}
 */
export function groupClassTeachersByClassId(teacherAssignments = []) {
  const grouped = new Map();
  const seenByClass = new Map();

  if (!Array.isArray(teacherAssignments)) {
    return grouped;
  }

  for (const row of teacherAssignments) {
    if (!row || row.responsibilityCategory !== 'CLASS_TEACHER') {
      continue;
    }
    const { classId, teacherProfileId } = row;
    if (!classId || !teacherProfileId) {
      continue;
    }

    let seenTeachers = seenByClass.get(classId);
    if (!seenTeachers) {
      seenTeachers = new Set();
      seenByClass.set(classId, seenTeachers);
    }
    if (seenTeachers.has(teacherProfileId)) {
      continue;
    }
    seenTeachers.add(teacherProfileId);

    let list = grouped.get(classId);
    if (!list) {
      list = [];
      grouped.set(classId, list);
    }
    list.push({
      teacherProfileId,
      teacherName: typeof row.teacherName === 'string' ? row.teacherName : '',
    });
  }

  return grouped;
}
