import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  COMMON_SUBJECT_PRESETS,
  deriveSessionDatesFromName,
  formatReadableDateRange,
  inferGradeLevelFromName,
  parseSectionList,
  suggestDefaultSessionName,
  suggestSubjectCode,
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
});

describe('AcademicsSetupStepper', () => {
  it('renders all 4 accessible steps with active state, subtexts, and ready CheckIcon badges', () => {
    const html = renderToStaticMarkup(
      createElement(AcademicsSetupStepper, {
        activeTab: 'classes',
        onSelectTab: () => {},
        activeSessionName: '2026-2027',
        classesCount: 1,
        subjectsCount: 3,
        mappedSubjectsCount: 0,
        selectedClassLabel: 'Class 10 - A',
        loadingSummary: false,
      })
    );

    expect(html).toContain('aria-label="Academics setup steps"');
    expect(html).toContain('Step 1 · Academic Year');
    expect(html).toContain('Active: 2026-2027');
    expect(html).toContain('Step 2 · Classes');
    expect(html).toContain('1 class');
    expect(html).toContain('Step 3 · Subjects');
    expect(html).toContain('3 subjects');
    expect(html).toContain('Step 4 · Class Subjects &amp; Teachers');
    expect(html).toContain('Set up Class 10 - A');
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('bg-fk-blue/10');
    expect(html).toContain('border-fk-blue');
    expect(html).toContain('text-fk-green');
    expect(html).toContain('<svg');
  });

  it('renders fallback subtexts cleanly when setup is empty', () => {
    const html = renderToStaticMarkup(
      createElement(AcademicsSetupStepper, {
        activeTab: 'sessions',
        activeSessionName: '',
        classesCount: 0,
        subjectsCount: 0,
        mappedSubjectsCount: 0,
        selectedClassLabel: '',
      })
    );

    expect(html).toContain('Create &amp; activate year');
    expect(html).toContain('Add classes or batches');
    expect(html).toContain('Add your subjects');
    expect(html).toContain('Connect subjects &amp; teachers');
    expect(html).not.toContain('text-fk-green');
  });
});
