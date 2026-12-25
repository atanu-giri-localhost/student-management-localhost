import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = process.cwd();
const TABLE_HEADER_STARTS_WITH_SL_NO =
  /<TableHeader>\s*<TableRow[^>]*>\s*<TableHead[^>]*>\s*Sl No\s*<\/TableHead>/;

function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

describe('academics redesign static contracts', () => {
  it('removes export controls from the admin students directory page', () => {
    const source = readRepoFile('src/app/admin/students/page.jsx');

    expect(source).not.toContain('exportHref');
    expect(source).not.toContain('exportParams');
    expect(source).not.toContain('/api/v1/students/export');
    expect(source).not.toContain('>Export<');
  });

  it('keeps CurriculumTab free of dead subjects step calls and wires dialogs, roles, and Sl No', () => {
    const source = readRepoFile('src/components/academics/CurriculumTab.jsx');

    expect(source).not.toMatch(/onGoToStep\s*(?:\?\.)?\(\s*['"]subjects['"]\s*\)/);
    expect(source).toMatch(/['"]CLASS_TEACHER['"]/);
    expect(source).toMatch(/['"]REGULAR_TEACHER['"]/);
    expect(source).toContain('AddSubjectsDialog');
    expect(source).toContain('SubjectsCatalogDialog');
    expect(source).toMatch(TABLE_HEADER_STARTS_WITH_SL_NO);
  });

  it('starts desktop TableHeader with Sl No in SessionsTab, ClassesTab, and SubjectsCatalogDialog', () => {
    for (const filePath of [
      'src/components/academics/SessionsTab.jsx',
      'src/components/academics/ClassesTab.jsx',
      'src/components/academics/SubjectsCatalogDialog.jsx',
    ]) {
      const source = readRepoFile(filePath);
      expect(source, `${filePath} should start <TableHeader> with Sl No`).toMatch(
        TABLE_HEADER_STARTS_WITH_SL_NO
      );
    }
  });

  it('wires presets, code suggestion, and teacher role constants in AddSubjectsDialog', () => {
    const source = readRepoFile('src/components/academics/AddSubjectsDialog.jsx');

    expect(source).toContain('COMMON_SUBJECT_PRESETS');
    expect(source).toContain('suggestSubjectCode');
    expect(source).toMatch(/['"]CLASS_TEACHER['"]/);
    expect(source).toMatch(/['"]REGULAR_TEACHER['"]/);
    expect(source).toContain('Regular Teacher');
    expect(source).not.toMatch(/subject teacher/i);
  });

  it('uses Regular Teacher (never Subject Teacher) in CurriculumTab', () => {
    const source = readRepoFile('src/components/academics/CurriculumTab.jsx');

    expect(source).toContain('Regular Teacher');
    expect(source).not.toMatch(/subject teacher/i);
  });

  it('wires smart defaults, class teacher grouping, lazy dialogs, and all tabs in admin academics page', () => {
    const source = readRepoFile('src/app/admin/academics/page.jsx');

    expect(source).toContain('resolveDefaultAcademicsTab');
    expect(source).toContain('groupClassTeachersByClassId');
    expect(source).toMatch(/const\s+(?:Lazy)?SessionFormDialog\s*=\s*(?:React\.)?lazy\s*\(/);
    expect(source).toMatch(/const\s+(?:Lazy)?ClassFormDialog\s*=\s*(?:React\.)?lazy\s*\(/);
    expect(source).toMatch(/['"]sessions['"]/);
    expect(source).toMatch(/['"]classes['"]/);
    expect(source).toMatch(/['"]curriculum['"]/);
  });
});
