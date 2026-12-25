import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  COMMON_SUBJECT_PRESETS,
  deriveSessionDatesFromName,
  formatClassDisplayName,
  formatReadableDateRange,
  groupClassTeachersByClassId,
  inferGradeLevelFromName,
  parseSectionList,
  resolveDefaultAcademicsTab,
  suggestDefaultSessionName,
  suggestSubjectCode,
  summarizeClassAssignments,
} from '@/components/academics/academics-helpers';
import { AcademicsSetupStepper } from '@/components/academics/AcademicsSetupStepper';

describe('academics-helpers', () => {
  it('exposes the expected COMMON_SUBJECT_PRESETS in order', () => {
    expect(COMMON_SUBJECT_PRESETS).toEqual([
      { name: 'Mathematics', code: 'MATH' },
      { name: 'Science', code: 'SCI' },
      { name: 'Physics', code: 'PHYS' },
      { name: 'Chemistry', code: 'CHEM' },
      { name: 'Biology', code: 'BIO' },
      { name: 'English', code: 'ENG' },
      { name: 'Hindi', code: 'HIN' },
      { name: 'Social Science', code: 'SST' },
      { name: 'Computer Science', code: 'CS' },
    ]);
  });

  it('suggests default YYYY-YYYY session name around the March academic-year boundary', () => {
    expect(suggestDefaultSessionName(new Date('2026-01-15T00:00:00.000Z'))).toBe('2025-2026');
    expect(suggestDefaultSessionName(new Date('2026-02-28T23:59:59.000Z'))).toBe('2025-2026');
    expect(suggestDefaultSessionName(new Date('2026-03-01T00:00:00.000Z'))).toBe('2026-2027');
    expect(suggestDefaultSessionName(new Date('2026-04-01T00:00:00.000Z'))).toBe('2026-2027');
    expect(suggestDefaultSessionName(new Date('2026-12-31T23:59:59.000Z'))).toBe('2026-2027');
    expect(suggestDefaultSessionName(new Date('invalid'))).toMatch(/^\d{4}-\d{4}$/);
  });

  it('derives April–March session dates from consecutive YYYY-YYYY names only', () => {
    expect(deriveSessionDatesFromName('2026-2027')).toEqual({
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    expect(deriveSessionDatesFromName('  2026 - 2027  ')).toEqual({
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    expect(deriveSessionDatesFromName('2026-2028')).toBeNull();
    expect(deriveSessionDatesFromName('2026-2026')).toBeNull();
    expect(deriveSessionDatesFromName('2027-2026')).toBeNull();
    expect(deriveSessionDatesFromName('2026-27')).toBeNull();
    expect(deriveSessionDatesFromName('')).toBeNull();
    expect(deriveSessionDatesFromName(null)).toBeNull();
    expect(deriveSessionDatesFromName(undefined)).toBeNull();
  });

  it('formats readable UTC date ranges in en-IN and falls back cleanly when invalid or missing', () => {
    expect(formatReadableDateRange('2026-04-01', '2027-03-31')).toBe('1 Apr 2026 – 31 Mar 2027');
    expect(formatReadableDateRange('2024-02-29', '2025-02-28')).toBe('29 Feb 2024 – 28 Feb 2025');
    expect(formatReadableDateRange(' 2026-04-01 ', ' 2027-03-31 ')).toBe('1 Apr 2026 – 31 Mar 2027');

    expect(formatReadableDateRange('2026-02-29', '2027-03-31')).toBe('—');
    expect(formatReadableDateRange('2026-04-31', '2027-03-31')).toBe('—');
    expect(formatReadableDateRange('2026-04-01', '')).toBe('—');
    expect(formatReadableDateRange('', '2027-03-31')).toBe('—');
    expect(formatReadableDateRange(null, undefined)).toBe('—');
    expect(formatReadableDateRange('invalid', 'invalid')).toBe('—');
  });

  it('infers grade levels 1..100 from class/batch names and ignores out-of-range numbers', () => {
    expect(inferGradeLevelFromName('Class 10')).toBe('10');
    expect(inferGradeLevelFromName('Std 8')).toBe('8');
    expect(inferGradeLevelFromName('12th')).toBe('12');
    expect(inferGradeLevelFromName('Grade 1')).toBe('1');
    expect(inferGradeLevelFromName('Class 100')).toBe('100');
    expect(inferGradeLevelFromName('Class 08')).toBe('8');
    expect(inferGradeLevelFromName('Batch 2026 - Class 11')).toBe('11');

    expect(inferGradeLevelFromName('Batch 2026')).toBe('');
    expect(inferGradeLevelFromName('Class 101')).toBe('');
    expect(inferGradeLevelFromName('Class 0')).toBe('');
    expect(inferGradeLevelFromName('Foundation')).toBe('');
    expect(inferGradeLevelFromName('')).toBe('');
    expect(inferGradeLevelFromName(null)).toBe('');
  });

  it('parses comma-separated section lists cleanly with case-insensitive deduplication and 50-char cap', () => {
    expect(parseSectionList('A, B, C')).toEqual(['A', 'B', 'C']);
    expect(parseSectionList(' , A , , B , ')).toEqual(['A', 'B']);
    expect(parseSectionList('Alpha, beta, ALPHA, Gamma, Beta')).toEqual(['Alpha', 'beta', 'Gamma']);

    const longToken = 'X'.repeat(60);
    const fiftyChars = 'X'.repeat(50);
    expect(parseSectionList(`${longToken}, ${'x'.repeat(55)}, Sec B`)).toEqual([fiftyChars, 'Sec B']);

    expect(parseSectionList('')).toEqual([null]);
    expect(parseSectionList('   ,  , ')).toEqual([null]);
    expect(parseSectionList(null)).toEqual([null]);
    expect(parseSectionList(undefined)).toEqual([null]);
  });

  it('suggests preset and derived subject codes and avoids case-insensitive collisions', () => {
    expect(suggestSubjectCode('Mathematics')).toBe('MATH');
    expect(suggestSubjectCode('mathematics')).toBe('MATH');
    expect(suggestSubjectCode('  Computer   Science  ')).toBe('CS');
    expect(suggestSubjectCode('Social Science')).toBe('SST');

    expect(suggestSubjectCode('History')).toBe('HIST');
    expect(suggestSubjectCode('Art')).toBe('ART');
    expect(suggestSubjectCode('Go')).toBe('GO');
    expect(suggestSubjectCode('Microbiology')).toBe('MICR');
    expect(suggestSubjectCode('Data Structures')).toBe('DS');
    expect(suggestSubjectCode('Physical Education')).toBe('PE');
    expect(suggestSubjectCode('A B C D E F G H I J')).toBe('ABCDEFGH');
    expect(suggestSubjectCode('C++')).toBe('C');

    expect(suggestSubjectCode('Mathematics', ['math'])).toBe('MATH2');
    expect(suggestSubjectCode('Mathematics', new Set(['MATH', 'MATH2']))).toBe('MATH3');
    expect(suggestSubjectCode('History', ['HIST', 'hist2'])).toBe('HIST3');

    expect(suggestSubjectCode('')).toBe('');
    expect(suggestSubjectCode('   ')).toBe('');
    expect(suggestSubjectCode('---!@#')).toBe('');
    expect(suggestSubjectCode(null)).toBe('');
  });

  it('formats class display names with and without section and handles null or missing values', () => {
    expect(formatClassDisplayName({ name: 'Class 10', section: 'A' })).toBe('Class 10 - A');
    expect(formatClassDisplayName({ name: '  Class 10  ', section: '  B  ' })).toBe('Class 10 - B');
    expect(formatClassDisplayName({ name: 'Class 9', section: '' })).toBe('Class 9');
    expect(formatClassDisplayName({ name: 'Class 9', section: '   ' })).toBe('Class 9');
    expect(formatClassDisplayName({ name: 'Class 9', section: null })).toBe('Class 9');
    expect(formatClassDisplayName({ name: 'Class 9' })).toBe('Class 9');

    expect(formatClassDisplayName(null)).toBe('');
    expect(formatClassDisplayName(undefined)).toBe('');
    expect(formatClassDisplayName({})).toBe('');
    expect(formatClassDisplayName({ name: '   ', section: 'A' })).toBe('');
    expect(formatClassDisplayName({ name: null, section: 'A' })).toBe('');
  });

  it('resolves default academics tab while preserving explicit valid tabs', () => {
    expect(resolveDefaultAcademicsTab('sessions', true)).toBe('sessions');
    expect(resolveDefaultAcademicsTab('sessions', false)).toBe('sessions');
    expect(resolveDefaultAcademicsTab('classes', true)).toBe('classes');
    expect(resolveDefaultAcademicsTab('classes', false)).toBe('classes');
    expect(resolveDefaultAcademicsTab('curriculum', true)).toBe('curriculum');
    expect(resolveDefaultAcademicsTab('curriculum', false)).toBe('curriculum');

    expect(resolveDefaultAcademicsTab(undefined, true)).toBe('classes');
    expect(resolveDefaultAcademicsTab(null, true)).toBe('classes');
    expect(resolveDefaultAcademicsTab('', true)).toBe('classes');
    expect(resolveDefaultAcademicsTab('subjects', true)).toBe('classes');
    expect(resolveDefaultAcademicsTab('unknown', true)).toBe('classes');

    expect(resolveDefaultAcademicsTab(undefined, false)).toBe('sessions');
    expect(resolveDefaultAcademicsTab(null, false)).toBe('sessions');
    expect(resolveDefaultAcademicsTab('', false)).toBe('sessions');
    expect(resolveDefaultAcademicsTab('subjects', false)).toBe('sessions');
    expect(resolveDefaultAcademicsTab('unknown', false)).toBe('sessions');
    expect(resolveDefaultAcademicsTab(undefined)).toBe('sessions');
  });

  it('summarizes unique subjects, unique teachers, and deduplicated CLASS_TEACHER entries', () => {
    const classSubjects = [
      { subjectId: 'sub-math' },
      { subjectId: 'sub-sci' },
      { subjectId: 'sub-math' },
      { subjectId: '' },
      null,
    ];
    const teacherAssignments = [
      {
        teacherProfileId: 't-1',
        teacherName: 'Anita Verma',
        responsibilityCategory: 'CLASS_TEACHER',
      },
      {
        teacherProfileId: 't-1',
        teacherName: 'Anita Verma',
        responsibilityCategory: 'CLASS_TEACHER',
      },
      {
        teacherProfileId: 't-1',
        teacherName: 'Anita Verma',
        responsibilityCategory: 'REGULAR_TEACHER',
      },
      {
        teacherProfileId: 't-2',
        teacherName: 'Rohan Das',
        responsibilityCategory: 'REGULAR_TEACHER',
      },
      {
        teacherProfileId: 't-3',
        teacherName: null,
        responsibilityCategory: 'CLASS_TEACHER',
      },
      {
        teacherProfileId: '',
        teacherName: 'Ignored',
        responsibilityCategory: 'CLASS_TEACHER',
      },
      null,
    ];

    expect(summarizeClassAssignments(classSubjects, teacherAssignments)).toEqual({
      subjectCount: 2,
      teacherCount: 3,
      classTeachers: [
        { teacherProfileId: 't-1', teacherName: 'Anita Verma' },
        { teacherProfileId: 't-3', teacherName: '' },
      ],
    });

    expect(summarizeClassAssignments()).toEqual({
      subjectCount: 0,
      teacherCount: 0,
      classTeachers: [],
    });
    expect(summarizeClassAssignments(null, null)).toEqual({
      subjectCount: 0,
      teacherCount: 0,
      classTeachers: [],
    });
  });

  it('groups deduplicated CLASS_TEACHER assignments by classId and ignores REGULAR_TEACHER', () => {
    const grouped = groupClassTeachersByClassId([
      {
        classId: 'cls-10a',
        teacherProfileId: 't-1',
        teacherName: 'Anita Verma',
        responsibilityCategory: 'CLASS_TEACHER',
      },
      {
        classId: 'cls-10a',
        teacherProfileId: 't-1',
        teacherName: 'Anita Verma',
        responsibilityCategory: 'CLASS_TEACHER',
      },
      {
        classId: 'cls-10a',
        teacherProfileId: 't-2',
        teacherName: 'Rohan Das',
        responsibilityCategory: 'REGULAR_TEACHER',
      },
      {
        classId: 'cls-10b',
        teacherProfileId: 't-1',
        teacherName: 'Anita Verma',
        responsibilityCategory: 'CLASS_TEACHER',
      },
      {
        classId: 'cls-10b',
        teacherProfileId: 't-3',
        teacherName: undefined,
        responsibilityCategory: 'CLASS_TEACHER',
      },
      {
        classId: '',
        teacherProfileId: 't-4',
        teacherName: 'Missing Class',
        responsibilityCategory: 'CLASS_TEACHER',
      },
      {
        classId: 'cls-10c',
        teacherProfileId: '',
        teacherName: 'Missing Teacher',
        responsibilityCategory: 'CLASS_TEACHER',
      },
      {
        classId: 'cls-10c',
        teacherProfileId: 't-5',
        teacherName: 'Subject Only',
        responsibilityCategory: 'REGULAR_TEACHER',
      },
      null,
    ]);

    expect(grouped).toBeInstanceOf(Map);
    expect(grouped.size).toBe(2);
    expect(grouped.get('cls-10a')).toEqual([
      { teacherProfileId: 't-1', teacherName: 'Anita Verma' },
    ]);
    expect(grouped.get('cls-10b')).toEqual([
      { teacherProfileId: 't-1', teacherName: 'Anita Verma' },
      { teacherProfileId: 't-3', teacherName: '' },
    ]);
    expect(grouped.has('cls-10c')).toBe(false);

    const empty = groupClassTeachersByClassId(null);
    expect(empty).toBeInstanceOf(Map);
    expect(empty.size).toBe(0);
  });
});

describe('AcademicsSetupStepper', () => {
  it('renders all 3 accessible steps with active state, subtexts, and ready CheckIcon badges', () => {
    const html = renderToStaticMarkup(
      createElement(AcademicsSetupStepper, {
        activeTab: 'classes',
        onSelectTab: () => {},
        activeSessionName: '2026-2027',
        classesCount: 1,
        mappedSubjectsCount: 0,
        selectedClassLabel: 'Class 10 - A',
        loadingSummary: false,
      })
    );

    expect(html).toContain('aria-label="Academics setup steps"');
    expect(html).toContain('Academic Year');
    expect(html).toContain('Active: 2026-2027');
    expect(html).toContain('Classes');
    expect(html).toContain('1 class');
    expect(html).toContain('Subjects &amp; Teachers');
    expect(html).toContain('Map Class 10 - A');
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('bg-cream-2');
    expect(html).toContain('border-navy');
    expect(html).toContain('text-fk-green');
    expect(html).toContain('<svg');
  });

  it('renders fallback subtexts cleanly when setup is empty', () => {
    const html = renderToStaticMarkup(
      createElement(AcademicsSetupStepper, {
        activeTab: 'sessions',
        activeSessionName: '',
        classesCount: 0,
        mappedSubjectsCount: 0,
        selectedClassLabel: '',
      })
    );

    expect(html).toContain('Create &amp; activate');
    expect(html).toContain('Add classes');
    expect(html).toContain('Map class subjects');
    expect(html).not.toContain('text-fk-green');
  });
});
