import { describe, expect, it } from 'vitest';
import { toSchoolResultDto } from '@/modules/school-results/school-results.dto';
import { assertCanManageSchoolResults } from '@/modules/school-results/school-results.permissions';
import {
  createSchoolResultSchema,
  schoolResultSubjectSchema,
  updateSchoolResultSchema,
} from '@/modules/school-results/school-results.schemas';

const SESSION_ID = '16000000-0000-4000-8000-000000000001';
const CLASS_ID = '17000000-0000-4000-8000-000000000001';
const STUDENT_ID = '14000000-0000-4000-8000-000000000001';
const ENROLLMENT_ID = '1a000000-0000-4000-8000-000000000001';
const RESULT_ID = '41000000-0000-4000-8000-000000000001';
const STAFF_USER_ID = '11000000-0000-4000-8000-000000000002';

function makeValidCreatePayload(overrides = {}) {
  return {
    academicSessionId: SESSION_ID,
    classId: CLASS_ID,
    studentId: STUDENT_ID,
    schoolName: 'Delhi Public School',
    examName: 'Half Yearly Examination',
    termType: 'HALF_YEARLY',
    examDate: '2026-09-15',
    subjects: [
      { subjectName: 'Mathematics', marksObtained: 88, maxMarks: 100, isAbsent: false },
      { subjectName: 'Science', marksObtained: 92, maxMarks: 100, isAbsent: false },
    ],
    ...overrides,
  };
}

describe('School Results unit tests', () => {
  describe('Zod validation', () => {
    it('accepts isAbsent=true with marksObtained=null and rejects non-null marksObtained when absent', () => {
      const absentOk = schoolResultSubjectSchema.safeParse({
        subjectName: 'English',
        isAbsent: true,
        marksObtained: null,
        maxMarks: 100,
      });
      expect(absentOk.success).toBe(true);

      const absentWithMarks = schoolResultSubjectSchema.safeParse({
        subjectName: 'English',
        isAbsent: true,
        marksObtained: 10,
        maxMarks: 100,
      });
      expect(absentWithMarks.success).toBe(false);
      expect(absentWithMarks.error.issues[0].path).toEqual(['marksObtained']);

      const presentWithNullMarks = schoolResultSubjectSchema.safeParse({
        subjectName: 'English',
        isAbsent: false,
        marksObtained: null,
        maxMarks: 100,
      });
      expect(presentWithNullMarks.success).toBe(false);
      expect(presentWithNullMarks.error.issues[0].path).toEqual(['marksObtained']);
    });

    it('rejects marksObtained > maxMarks', () => {
      const res = schoolResultSubjectSchema.safeParse({
        subjectName: 'Physics',
        isAbsent: false,
        marksObtained: 101,
        maxMarks: 100,
      });
      expect(res.success).toBe(false);
      expect(res.error.issues[0].path).toEqual(['marksObtained']);
    });

    it('rejects duplicate case-insensitive subject names on create and update', () => {
      const createRes = createSchoolResultSchema.safeParse(
        makeValidCreatePayload({
          subjects: [
            { subjectName: 'Mathematics', marksObtained: 80, maxMarks: 100 },
            { subjectName: '  mathematics  ', marksObtained: 85, maxMarks: 100 },
          ],
        })
      );
      expect(createRes.success).toBe(false);
      expect(createRes.error.issues[0].path).toEqual(['subjects', 1, 'subjectName']);

      const updateRes = updateSchoolResultSchema.safeParse({
        subjects: [
          { subjectName: 'Science', marksObtained: 75, maxMarks: 100 },
          { subjectName: 'SCIENCE', marksObtained: 78, maxMarks: 100 },
        ],
      });
      expect(updateRes.success).toBe(false);
      expect(updateRes.error.issues[0].path).toEqual(['subjects', 1, 'subjectName']);
    });

    it('enforces .strict() rejecting server-derived fields enrollmentId, totalObtained, totalMax, and percentage', () => {
      for (const [field, value] of [
        ['enrollmentId', ENROLLMENT_ID],
        ['totalObtained', 180],
        ['totalMax', 200],
        ['percentage', 90],
      ]) {
        const createRes = createSchoolResultSchema.safeParse(
          makeValidCreatePayload({ [field]: value })
        );
        expect(createRes.success, `create rejects ${field}`).toBe(false);

        const updateRes = updateSchoolResultSchema.safeParse({
          examName: 'Updated Exam',
          [field]: value,
        });
        expect(updateRes.success, `update rejects ${field}`).toBe(false);
      }

      expect(updateSchoolResultSchema.safeParse({}).success).toBe(false);
    });
  });

  describe('assertCanManageSchoolResults', () => {
    it('allows SUPER_ADMIN and COACHING_ADMIN and rejects TEACHER, PARENT, and STUDENT with 403', () => {
      expect(
        assertCanManageSchoolResults({ activeRole: 'SUPER_ADMIN', roles: ['SUPER_ADMIN'] })
      ).toBeNull();
      expect(
        assertCanManageSchoolResults({ activeRole: 'COACHING_ADMIN', roles: ['COACHING_ADMIN'] })
      ).toBeNull();

      for (const role of ['TEACHER', 'PARENT', 'STUDENT']) {
        const res = assertCanManageSchoolResults({ activeRole: role, roles: [role] }, 'req_sr_1');
        expect(res?.status, `role=${role}`).toBe(403);
      }

      // Honors activeRole strictly on multi-role sessions
      const downgraded = assertCanManageSchoolResults({
        activeRole: 'TEACHER',
        assignedRoles: ['SUPER_ADMIN', 'TEACHER'],
        roles: ['SUPER_ADMIN', 'TEACHER'],
      });
      expect(downgraded?.status).toBe(403);
    });
  });

  describe('toSchoolResultDto', () => {
    const sampleRecord = {
      id: RESULT_ID,
      academicSessionId: SESSION_ID,
      sessionName: '2026-27',
      classId: CLASS_ID,
      className: 'Class X',
      classSection: 'A',
      enrollmentId: ENROLLMENT_ID,
      studentId: STUDENT_ID,
      studentName: 'Aarav Sharma',
      admissionNumber: 'ADM-2026-001',
      schoolName: 'Delhi Public School',
      examName: 'Half Yearly',
      termType: 'HALF_YEARLY',
      examDate: '2026-09-15',
      totalObtained: 88,
      totalMax: 100,
      percentage: 88,
      gradeLabel: 'A',
      remarks: 'Consistent progress',
      subjects: [
        {
          id: '42000000-0000-4000-8000-000000000001',
          schoolResultId: RESULT_ID,
          subjectName: 'Mathematics',
          marksObtained: 88,
          maxMarks: 100,
          isAbsent: 0,
          remarks: null,
        },
      ],
      recordedByUserId: STAFF_USER_ID,
      updatedByUserId: STAFF_USER_ID,
      createdAt: '2026-09-16T00:00:00.000Z',
      updatedAt: '2026-09-16T00:00:00.000Z',
    };

    it('strips recordedByUserId and updatedByUserId for STUDENT and PARENT (including activeRole downgrade)', () => {
      for (const session of [
        { activeRole: 'STUDENT', roles: ['STUDENT'] },
        { activeRole: 'PARENT', roles: ['PARENT'] },
        { activeRole: 'STUDENT', assignedRoles: ['COACHING_ADMIN', 'STUDENT'], roles: ['COACHING_ADMIN', 'STUDENT'] },
      ]) {
        const dto = toSchoolResultDto(sampleRecord, session);
        expect('recordedByUserId' in dto).toBe(false);
        expect('updatedByUserId' in dto).toBe(false);
        expect(dto.subjects[0].isAbsent).toBe(false);
      }

      for (const role of ['SUPER_ADMIN', 'COACHING_ADMIN', 'TEACHER']) {
        const dto = toSchoolResultDto(sampleRecord, { activeRole: role, roles: [role] });
        expect(dto.recordedByUserId).toBe(STAFF_USER_ID);
        expect(dto.updatedByUserId).toBe(STAFF_USER_ID);
      }
    });
  });
});
