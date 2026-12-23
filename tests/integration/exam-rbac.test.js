import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  GET as listExamMarksRoute,
  POST as createExamMarkRoute,
} from '@/app/api/v1/exam-marks/route';
import { PATCH as updateExamMarkRoute } from '@/app/api/v1/exam-marks/[id]/route';
import {
  GET as listExaminationsRoute,
  POST as createExaminationRoute,
} from '@/app/api/v1/examinations/route';
import {
  GET as getExaminationRoute,
  PATCH as updateExaminationRoute,
} from '@/app/api/v1/examinations/[id]/route';
import { GET as getExamResultsRoute } from '@/app/api/v1/examinations/[id]/results/route';
import { POST as createExamSubjectRoute } from '@/app/api/v1/examinations/[id]/subjects/route';
import { PATCH as updateExamSubjectRoute } from '@/app/api/v1/examinations/[id]/subjects/[subjectEntryId]/route';
import {
  GET as listPerformanceRecordsRoute,
  POST as createPerformanceRecordRoute,
} from '@/app/api/v1/performance/records/route';
import { GET as getStudentResultsRoute } from '@/app/api/v1/performance/students/[studentId]/results/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import {
  assertClassTeacherAssignedToClass,
  assertTeacherAssignedToClass,
  assertTeacherAssignedToClassSubject,
} from '@/modules/teachers/teachers.permissions';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let dbAcademics;
let dbStudents;
let dbPerformance;
let workerEnvSpy;

const SESSION_SECRET = 'integration_test_exam_rbac_secret_32chars';

const TOK_ADMIN = 'exam_rbac_admin_tok_123456';
const TOK_DUAL = 'exam_rbac_dual_tok_123456';
const TOK_PURE_REG = 'exam_rbac_reg_tok_123456';

const ROLE_ADMIN = '10000000-0000-4000-8000-000000000002';
const ROLE_TEACHER = '10000000-0000-4000-8000-000000000003';
const ROLE_STUDENT = '10000000-0000-4000-8000-000000000004';

const USER_ADMIN = '11000000-0000-4000-8000-000000000002';
const USER_DUAL = '11000000-0000-4000-8000-000000000003';
const USER_PURE_REG = '11000000-0000-4000-8000-000000000004';

const SESSION_ID = '16000000-0000-4000-8000-000000000001';
const CLASS_A = '17000000-0000-4000-8000-000000000001';
const CLASS_B = '17000000-0000-4000-8000-000000000002';
const CLASS_C = '17000000-0000-4000-8000-000000000003';

const SUB_MATH = '18000000-0000-4000-8000-000000000001';
const SUB_SCI = '18000000-0000-4000-8000-000000000002';

const TEACHER_DUAL = '1b000000-0000-4000-8000-000000000001';
const TEACHER_PURE_REG = '1b000000-0000-4000-8000-000000000002';

const STUDENT_A = '14000000-0000-4000-8000-000000000001';
const STUDENT_B = '14000000-0000-4000-8000-000000000002';
const STUDENT_C = '14000000-0000-4000-8000-000000000003';

const ENROLL_A = '1a000000-0000-4000-8000-000000000001';
const ENROLL_B = '1a000000-0000-4000-8000-000000000002';
const ENROLL_C = '1a000000-0000-4000-8000-000000000003';

const EXAM_SESSION_WIDE = '22000000-0000-4000-8000-000000000001';
const EXAM_PUB_B = '22000000-0000-4000-8000-000000000002';
const EXAM_UNPUB_B = '22000000-0000-4000-8000-000000000003';
const EXAM_PUB_C = '22000000-0000-4000-8000-000000000004';
const PAPER_B_SCI = '23000000-0000-4000-8000-000000000002';
const MARK_B_SCI = '24000000-0000-4000-8000-000000000002';

function makeReq(url, { method = 'GET', token, body } = {}) {
  const headers = new Headers();
  if (token) headers.set('cookie', `sms_session=${token}`);
  if (method !== 'GET' && method !== 'HEAD') headers.set('origin', 'http://localhost:3000');
  if (body !== undefined) headers.set('content-type', 'application/json');
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Class-Teacher vs Regular-Teacher Exam RBAC Integration Tests', () => {
  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: false });
    testEnv = {
      ...ctx.env,
      SESSION_SECRET,
      ENVIRONMENT: 'test',
      NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
    };
    dbIdentity = ctx.dbs[D1_BINDINGS.IDENTITY];
    dbAcademics = ctx.dbs[D1_BINDINGS.ACADEMICS];
    dbStudents = ctx.dbs[D1_BINDINGS.STUDENTS];
    dbPerformance = ctx.dbs[D1_BINDINGS.PERFORMANCE];
    workerEnvSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);

    const now = new Date().toISOString();
    const expiry = new Date(Date.now() + 86_400_000).toISOString();

    await dbIdentity
      .prepare(
        `INSERT INTO roles (id, name, description) VALUES
           (?, 'COACHING_ADMIN', 'Admin'),
           (?, 'TEACHER', 'Teacher'),
           (?, 'STUDENT', 'Student')`
      )
      .bind(ROLE_ADMIN, ROLE_TEACHER, ROLE_STUDENT)
      .run();

    for (const [uid, phone, rid, tok, activeRole] of [
      [USER_ADMIN, '+919910000001', ROLE_ADMIN, TOK_ADMIN, 'COACHING_ADMIN'],
      [USER_DUAL, '+919910000002', ROLE_TEACHER, TOK_DUAL, 'TEACHER'],
      [USER_PURE_REG, '+919910000003', ROLE_TEACHER, TOK_PURE_REG, 'TEACHER'],
    ]) {
      await dbIdentity
        .prepare('INSERT INTO users (id, phone_normalized, is_active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)')
        .bind(uid, phone, now, now)
        .run();
      await dbIdentity
        .prepare('INSERT INTO user_roles (id, user_id, role_id) VALUES (?, ?, ?)')
        .bind(crypto.randomUUID(), uid, rid)
        .run();
      await dbIdentity
        .prepare(
          `INSERT INTO sessions (id, user_id, token_hash, active_role, ip_address, user_agent, expires_at, created_at)
           VALUES (?, ?, ?, ?, '127.0.0.1', 'vitest', ?, ?)`
        )
        .bind(crypto.randomUUID(), uid, await hashSessionToken(tok), activeRole, expiry, now)
        .run();
    }

    await dbAcademics.batch([
      dbAcademics
        .prepare(
          `INSERT INTO academic_sessions (id, name, start_date, end_date, is_active, created_at)
           VALUES (?, '2026-27', '2026-04-01', '2027-03-31', 1, ?)`
        )
        .bind(SESSION_ID, now),
      dbAcademics
        .prepare(
          `INSERT INTO classes (id, name, grade_level, section) VALUES
             (?, 'Class A', 10, 'A'),
             (?, 'Class B', 10, 'B'),
             (?, 'Class C', 10, 'C')`
        )
        .bind(CLASS_A, CLASS_B, CLASS_C),
      dbAcademics
        .prepare(
          `INSERT INTO subjects (id, name, code, created_at) VALUES
             (?, 'Mathematics', 'MATH', ?),
             (?, 'Science', 'SCI', ?)`
        )
        .bind(SUB_MATH, now, SUB_SCI, now),
      dbAcademics
        .prepare(
          `INSERT INTO class_subjects (id, academic_session_id, class_id, subject_id) VALUES
             (?, ?, ?, ?),
             (?, ?, ?, ?),
             (?, ?, ?, ?),
             (?, ?, ?, ?),
             (?, ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(), SESSION_ID, CLASS_A, SUB_MATH,
          crypto.randomUUID(), SESSION_ID, CLASS_A, SUB_SCI,
          crypto.randomUUID(), SESSION_ID, CLASS_B, SUB_MATH,
          crypto.randomUUID(), SESSION_ID, CLASS_B, SUB_SCI,
          crypto.randomUUID(), SESSION_ID, CLASS_C, SUB_MATH
        ),
      dbAcademics
        .prepare(
          `INSERT INTO teacher_profiles (id, user_id, employee_code, full_name, joining_date, employment_status, created_at) VALUES
             (?, ?, 'EMP-DUAL', 'Dual Teacher', '2025-01-01', 'ACTIVE', ?),
             (?, ?, 'EMP-REG', 'Regular Teacher', '2025-01-01', 'ACTIVE', ?)`
        )
        .bind(TEACHER_DUAL, USER_DUAL, now, TEACHER_PURE_REG, USER_PURE_REG, now),
      // DUAL_TEACHER: CLASS_TEACHER on Class A (Math only — NOT Science!), REGULAR_TEACHER on Class B (Math).
      // PURE_REG_TEACHER: REGULAR_TEACHER on Class B (Science).
      dbAcademics
        .prepare(
          `INSERT INTO teacher_assignments (id, teacher_profile_id, academic_session_id, class_id, subject_id, responsibility_category, created_at) VALUES
             (?, ?, ?, ?, ?, 'CLASS_TEACHER', ?),
             (?, ?, ?, ?, ?, 'REGULAR_TEACHER', ?),
             (?, ?, ?, ?, ?, 'REGULAR_TEACHER', ?)`
        )
        .bind(
          crypto.randomUUID(), TEACHER_DUAL, SESSION_ID, CLASS_A, SUB_MATH, now,
          crypto.randomUUID(), TEACHER_DUAL, SESSION_ID, CLASS_B, SUB_MATH, now,
          crypto.randomUUID(), TEACHER_PURE_REG, SESSION_ID, CLASS_B, SUB_SCI, now
        ),
    ]);

    await dbStudents.batch([
      dbStudents
        .prepare(
          `INSERT INTO students (id, admission_number, full_name, date_of_birth, gender, emergency_contact_name, emergency_contact_phone, lifecycle_status, admission_date, created_at, updated_at) VALUES
             (?, 'ADM-A1', 'Student A', '2011-01-01', 'Male', 'Parent A', '+919800000001', 'ACTIVE', '2026-04-01', ?, ?),
             (?, 'ADM-B1', 'Student B', '2011-02-02', 'Female', 'Parent B', '+919800000002', 'ACTIVE', '2026-04-01', ?, ?),
             (?, 'ADM-C1', 'Student C', '2011-03-03', 'Male', 'Parent C', '+919800000003', 'ACTIVE', '2026-04-01', ?, ?)`
        )
        .bind(STUDENT_A, now, now, STUDENT_B, now, now, STUDENT_C, now, now),
      dbStudents
        .prepare(
          `INSERT INTO enrollments (id, student_id, academic_session_id, class_id, roll_number, enrollment_status, start_date, created_at) VALUES
             (?, ?, ?, ?, '01', 'ACTIVE', '2026-04-01', ?),
             (?, ?, ?, ?, '01', 'ACTIVE', '2026-04-01', ?),
             (?, ?, ?, ?, '01', 'ACTIVE', '2026-04-01', ?)`
        )
        .bind(ENROLL_A, STUDENT_A, SESSION_ID, CLASS_A, now, ENROLL_B, STUDENT_B, SESSION_ID, CLASS_B, now, ENROLL_C, STUDENT_C, SESSION_ID, CLASS_C, now),
    ]);

    await dbPerformance.batch([
      dbPerformance
        .prepare(
          `INSERT INTO grading_scales (id, academic_session_id, name, grade_label, min_percentage, max_percentage, grade_point, is_passing, effective_from, is_active, created_at) VALUES
             (?, ?, 'Standard', 'A', 80, 100, 10, 1, '2026-04-01', 1, ?),
             (?, ?, 'Standard', 'B', 50, 79.99, 8, 1, '2026-04-01', 1, ?),
             (?, ?, 'Standard', 'F', 0, 49.99, 0, 0, '2026-04-01', 1, ?)`
        )
        .bind(
          crypto.randomUUID(), SESSION_ID, now,
          crypto.randomUUID(), SESSION_ID, now,
          crypto.randomUUID(), SESSION_ID, now
        ),
      dbPerformance
        .prepare(
          `INSERT INTO examinations (id, academic_session_id, class_id, name, exam_type, start_date, end_date, is_published, created_by_user_id, created_at) VALUES
             (?, ?, NULL, 'Session Wide Exam', 'HALF_YEARLY', '2026-09-01', '2026-09-10', 0, ?, ?),
             (?, ?, ?, 'Class B Published Exam', 'UNIT_TEST', '2026-08-01', '2026-08-05', 1, ?, ?),
             (?, ?, ?, 'Class B Draft Exam', 'UNIT_TEST', '2026-08-10', '2026-08-12', 0, ?, ?),
             (?, ?, ?, 'Class C Published Exam', 'UNIT_TEST', '2026-08-15', '2026-08-17', 1, ?, ?)`
        )
        .bind(
          EXAM_SESSION_WIDE, SESSION_ID, USER_ADMIN, now,
          EXAM_PUB_B, SESSION_ID, CLASS_B, USER_ADMIN, now,
          EXAM_UNPUB_B, SESSION_ID, CLASS_B, USER_ADMIN, now,
          EXAM_PUB_C, SESSION_ID, CLASS_C, USER_ADMIN, now
        ),
      dbPerformance
        .prepare(
          `INSERT INTO exam_subjects (id, examination_id, class_id, subject_id, exam_date, max_marks, passing_marks)
           VALUES (?, ?, ?, ?, '2026-08-02', 100, 35)`
        )
        .bind(PAPER_B_SCI, EXAM_PUB_B, CLASS_B, SUB_SCI),
      dbPerformance
        .prepare(
          `INSERT INTO exam_marks (id, exam_subject_id, enrollment_id, marks_obtained, is_absent, remarks, entered_by_teacher_id, created_at)
           VALUES (?, ?, ?, 76, 0, 'Good', ?, ?)`
        )
        .bind(MARK_B_SCI, PAPER_B_SCI, ENROLL_B, TEACHER_DUAL, now),
      // Daily remark written by PURE_REG_TEACHER on Student A (Class A) to verify CLASS_TEACHER sees all teachers' remarks
      dbPerformance
        .prepare(
          `INSERT INTO performance_records (id, enrollment_id, teacher_profile_id, subject_id, evaluation_date, category, marks_obtained, max_marks, remarks, created_at)
           VALUES (?, ?, ?, ?, '2026-08-03', 'CLASS_TEST', 18, 20, 'Strong science quiz', ?)`
        )
        .bind(crypto.randomUUID(), ENROLL_A, TEACHER_PURE_REG, SUB_SCI, now),
    ]);
  }, 120_000);

  afterAll(async () => {
    workerEnvSpy?.mockRestore();
    await ctx?.cleanup?.();
  });

  it('allows dual-assigned CLASS_TEACHER full exam, unassigned-subject paper/mark, results, and all-teacher remarks access on Class A', async () => {
    const createRes = await createExaminationRoute(
      makeReq('http://localhost:3000/api/v1/examinations', {
        method: 'POST',
        token: TOK_DUAL,
        body: {
          academicSessionId: SESSION_ID,
          classId: CLASS_A,
          name: 'Class A Term Test',
          examType: 'UNIT_TEST',
          startDate: '2026-09-10',
          endDate: '2026-09-12',
          isPublished: false,
        },
      })
    );
    expect(createRes.status).toBe(201);
    const examA = (await createRes.json()).data;
    expect(examA.classId).toBe(CLASS_A);
    expect(examA.isPublished).toBe(false);

    // Edit Class A exam while unpublished
    const patchExamRes = await updateExaminationRoute(
      makeReq(`http://localhost:3000/api/v1/examinations/${examA.id}`, {
        method: 'PATCH',
        token: TOK_DUAL,
        body: { name: 'Class A Term Test Revised' },
      }),
      { params: Promise.resolve({ id: examA.id }) }
    );
    expect(patchExamRes.status).toBe(200);
    expect((await patchExamRes.json()).data).toMatchObject({
      name: 'Class A Term Test Revised',
      isPublished: false,
    });

    // Add Science paper (NOT assigned to DUAL_TEACHER!) on Class A
    const addPaperRes = await createExamSubjectRoute(
      makeReq(`http://localhost:3000/api/v1/examinations/${examA.id}/subjects`, {
        method: 'POST',
        token: TOK_DUAL,
        body: {
          classId: CLASS_A,
          subjectId: SUB_SCI,
          examDate: '2026-09-11',
          maxMarks: 100,
          passingMarks: 35,
        },
      }),
      { params: Promise.resolve({ id: examA.id }) }
    );
    expect(addPaperRes.status).toBe(201);
    const paperASci = (await addPaperRes.json()).data;

    // Update Science paper on Class A
    const patchPaperRes = await updateExamSubjectRoute(
      makeReq(`http://localhost:3000/api/v1/examinations/${examA.id}/subjects/${paperASci.id}`, {
        method: 'PATCH',
        token: TOK_DUAL,
        body: { maxMarks: 80, passingMarks: 28 },
      }),
      { params: Promise.resolve({ id: examA.id, subjectEntryId: paperASci.id }) }
    );
    expect(patchPaperRes.status).toBe(200);

    // Enter & update mark for Science (unassigned subject!) in Class A while unpublished
    const markRes = await createExamMarkRoute(
      makeReq('http://localhost:3000/api/v1/exam-marks', {
        method: 'POST',
        token: TOK_DUAL,
        body: {
          examSubjectId: paperASci.id,
          enrollmentId: ENROLL_A,
          isAbsent: false,
          marksObtained: 68,
          remarks: 'Good effort',
        },
      })
    );
    expect(markRes.status).toBe(201);
    const markA = (await markRes.json()).data;

    const patchMarkRes = await updateExamMarkRoute(
      makeReq(`http://localhost:3000/api/v1/exam-marks/${markA.id}`, {
        method: 'PATCH',
        token: TOK_DUAL,
        body: { isAbsent: false, marksObtained: 72 },
      }),
      { params: Promise.resolve({ id: markA.id }) }
    );
    expect(patchMarkRes.status).toBe(200);
    expect((await patchMarkRes.json()).data.marksObtained).toBe(72);

    // Publish Class A exam
    const publishRes = await updateExaminationRoute(
      makeReq(`http://localhost:3000/api/v1/examinations/${examA.id}`, {
        method: 'PATCH',
        token: TOK_DUAL,
        body: { isPublished: true },
      }),
      { params: Promise.resolve({ id: examA.id }) }
    );
    expect(publishRes.status).toBe(200);
    expect((await publishRes.json()).data.isPublished).toBe(true);

    // Post-publish mark edit is locked with 409 for CLASS_TEACHER
    expect(
      (
        await updateExamMarkRoute(
          makeReq(`http://localhost:3000/api/v1/exam-marks/${markA.id}`, {
            method: 'PATCH',
            token: TOK_DUAL,
            body: { isAbsent: false, marksObtained: 75 },
          }),
          { params: Promise.resolve({ id: markA.id }) }
        )
      ).status
    ).toBe(409);

    // Consolidated Class A results
    const classResultsRes = await getExamResultsRoute(
      makeReq(`http://localhost:3000/api/v1/examinations/${examA.id}/results?classId=${CLASS_A}`, {
        token: TOK_DUAL,
      }),
      { params: Promise.resolve({ id: examA.id }) }
    );
    expect(classResultsRes.status).toBe(200);

    // Student A individual results
    const studentResultsRes = await getStudentResultsRoute(
      makeReq(`http://localhost:3000/api/v1/performance/students/${STUDENT_A}/results`, {
        token: TOK_DUAL,
      }),
      { params: Promise.resolve({ studentId: STUDENT_A }) }
    );
    expect(studentResultsRes.status).toBe(200);

    // All teachers' daily remarks for Class A (includes PURE_REG_TEACHER's remark)
    const remarksRes = await listPerformanceRecordsRoute(
      makeReq(`http://localhost:3000/api/v1/performance/records?studentId=${STUDENT_A}`, {
        token: TOK_DUAL,
      })
    );
    expect(remarksRes.status).toBe(200);
    const remarksJson = await remarksRes.json();
    expect(remarksJson.data.some((r) => r.teacherProfileId === TEACHER_PURE_REG)).toBe(true);
  });

  it('denies the same dual-assigned teacher 403 on Class B (REGULAR_TEACHER), Class C (unassigned), and session-wide exam headers', async () => {
    for (const targetClass of [CLASS_B, CLASS_C]) {
      const createRes = await createExaminationRoute(
        makeReq('http://localhost:3000/api/v1/examinations', {
          method: 'POST',
          token: TOK_DUAL,
          body: {
            academicSessionId: SESSION_ID,
            classId: targetClass,
            name: 'Unauthorized Exam',
            examType: 'UNIT_TEST',
            startDate: '2026-09-20',
            endDate: '2026-09-21',
          },
        })
      );
      expect(createRes.status, `POST exam ${targetClass}`).toBe(403);
    }

    // PATCH session-wide exam header (class_id IS NULL) -> 403
    expect(
      (
        await updateExaminationRoute(
          makeReq(`http://localhost:3000/api/v1/examinations/${EXAM_SESSION_WIDE}`, {
            method: 'PATCH',
            token: TOK_DUAL,
            body: { name: 'Tampered Header' },
          }),
          { params: Promise.resolve({ id: EXAM_SESSION_WIDE }) }
        )
      ).status
    ).toBe(403);

    // Papers on Class B & Class C -> 403
    for (const [examId, classId] of [
      [EXAM_PUB_B, CLASS_B],
      [EXAM_PUB_C, CLASS_C],
    ]) {
      expect(
        (
          await createExamSubjectRoute(
            makeReq(`http://localhost:3000/api/v1/examinations/${examId}/subjects`, {
              method: 'POST',
              token: TOK_DUAL,
              body: {
                classId,
                subjectId: SUB_MATH,
                examDate: '2026-08-03',
                maxMarks: 100,
                passingMarks: 35,
              },
            }),
            { params: Promise.resolve({ id: examId }) }
          )
        ).status,
        `POST paper ${classId}`
      ).toBe(403);
    }

    // Marks & results on Class B -> 403
    expect(
      (
        await listExamMarksRoute(
          makeReq(`http://localhost:3000/api/v1/exam-marks?examSubjectId=${PAPER_B_SCI}`, {
            token: TOK_DUAL,
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await createExamMarkRoute(
          makeReq('http://localhost:3000/api/v1/exam-marks', {
            method: 'POST',
            token: TOK_DUAL,
            body: {
              examSubjectId: PAPER_B_SCI,
              enrollmentId: ENROLL_B,
              isAbsent: false,
              marksObtained: 80,
            },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getExamResultsRoute(
          makeReq(`http://localhost:3000/api/v1/examinations/${EXAM_PUB_B}/results?classId=${CLASS_B}`, {
            token: TOK_DUAL,
          }),
          { params: Promise.resolve({ id: EXAM_PUB_B }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getStudentResultsRoute(
          makeReq(`http://localhost:3000/api/v1/performance/students/${STUDENT_B}/results`, {
            token: TOK_DUAL,
          }),
          { params: Promise.resolve({ studentId: STUDENT_B }) }
        )
      ).status
    ).toBe(403);
  });

  it('restricts pure REGULAR_TEACHER to read-only published exams and daily marks while denying all exam management/results routes', async () => {
    expect(
      (
        await createExaminationRoute(
          makeReq('http://localhost:3000/api/v1/examinations', {
            method: 'POST',
            token: TOK_PURE_REG,
            body: {
              academicSessionId: SESSION_ID,
              classId: CLASS_B,
              name: 'Reg Teacher Exam',
              examType: 'UNIT_TEST',
              startDate: '2026-10-01',
              endDate: '2026-10-02',
            },
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await updateExaminationRoute(
          makeReq(`http://localhost:3000/api/v1/examinations/${EXAM_PUB_B}`, {
            method: 'PATCH',
            token: TOK_PURE_REG,
            body: { name: 'Edited' },
          }),
          { params: Promise.resolve({ id: EXAM_PUB_B }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await createExamSubjectRoute(
          makeReq(`http://localhost:3000/api/v1/examinations/${EXAM_PUB_B}/subjects`, {
            method: 'POST',
            token: TOK_PURE_REG,
            body: {
              classId: CLASS_B,
              subjectId: SUB_MATH,
              examDate: '2026-08-03',
              maxMarks: 100,
              passingMarks: 35,
            },
          }),
          { params: Promise.resolve({ id: EXAM_PUB_B }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await updateExamSubjectRoute(
          makeReq(`http://localhost:3000/api/v1/examinations/${EXAM_PUB_B}/subjects/${PAPER_B_SCI}`, {
            method: 'PATCH',
            token: TOK_PURE_REG,
            body: { maxMarks: 90 },
          }),
          { params: Promise.resolve({ id: EXAM_PUB_B, subjectEntryId: PAPER_B_SCI }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await listExamMarksRoute(
          makeReq('http://localhost:3000/api/v1/exam-marks', { token: TOK_PURE_REG })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await listExamMarksRoute(
          makeReq(`http://localhost:3000/api/v1/exam-marks?examSubjectId=${PAPER_B_SCI}`, {
            token: TOK_PURE_REG,
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await createExamMarkRoute(
          makeReq('http://localhost:3000/api/v1/exam-marks', {
            method: 'POST',
            token: TOK_PURE_REG,
            body: {
              examSubjectId: PAPER_B_SCI,
              enrollmentId: ENROLL_B,
              isAbsent: false,
              marksObtained: 70,
            },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await updateExamMarkRoute(
          makeReq(`http://localhost:3000/api/v1/exam-marks/${MARK_B_SCI}`, {
            method: 'PATCH',
            token: TOK_PURE_REG,
            body: { isAbsent: false, marksObtained: 71 },
          }),
          { params: Promise.resolve({ id: MARK_B_SCI }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await getExamResultsRoute(
          makeReq(`http://localhost:3000/api/v1/examinations/${EXAM_PUB_B}/results?classId=${CLASS_B}`, {
            token: TOK_PURE_REG,
          }),
          { params: Promise.resolve({ id: EXAM_PUB_B }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getStudentResultsRoute(
          makeReq(`http://localhost:3000/api/v1/performance/students/${STUDENT_B}/results`, {
            token: TOK_PURE_REG,
          }),
          { params: Promise.resolve({ studentId: STUDENT_B }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getExaminationRoute(
          makeReq(`http://localhost:3000/api/v1/examinations/${EXAM_UNPUB_B}`, {
            token: TOK_PURE_REG,
          }),
          { params: Promise.resolve({ id: EXAM_UNPUB_B }) }
        )
      ).status
    ).toBe(403);

    // Succeeds on read-only PUBLISHED examinations list (assigned class B only)
    const listRes = await listExaminationsRoute(
      makeReq('http://localhost:3000/api/v1/examinations', { token: TOK_PURE_REG })
    );
    expect(listRes.status).toBe(200);
    const listedIds = (await listRes.json()).data.map((e) => e.id);
    expect(listedIds).toContain(EXAM_PUB_B);
    expect(listedIds).not.toContain(EXAM_UNPUB_B);
    expect(listedIds).not.toContain(EXAM_PUB_C);
    expect(listedIds).not.toContain(EXAM_SESSION_WIDE);

    // Succeeds on daily marks / remarks for assigned class B & subject Science
    const dailyRes = await createPerformanceRecordRoute(
      makeReq('http://localhost:3000/api/v1/performance/records', {
        method: 'POST',
        token: TOK_PURE_REG,
        body: {
          enrollmentId: ENROLL_B,
          subjectId: SUB_SCI,
          evaluationDate: '2026-08-05',
          category: 'CLASS_TEST',
          marksObtained: 19,
          maxMarks: 20,
          remarks: 'Consistent homework and class test score',
        },
      })
    );
    expect(dailyRes.status).toBe(201);
  });

  it('honors session.activeRole in teachers.permissions.js helpers', async () => {
    const downgradedSession = {
      activeRole: 'STUDENT',
      assignedRoles: ['TEACHER', 'STUDENT'],
      roles: ['TEACHER', 'STUDENT'],
      profiles: { teacherProfileId: TEACHER_DUAL },
    };
    const activeTeacherSession = {
      activeRole: 'TEACHER',
      assignedRoles: ['TEACHER', 'STUDENT'],
      roles: ['TEACHER', 'STUDENT'],
      profiles: { teacherProfileId: TEACHER_DUAL },
    };

    expect(
      (
        await assertTeacherAssignedToClass(dbAcademics, downgradedSession, {
          academicSessionId: SESSION_ID,
          classId: CLASS_A,
        })
      )?.status
    ).toBe(403);
    expect(
      (
        await assertClassTeacherAssignedToClass(dbAcademics, downgradedSession, {
          academicSessionId: SESSION_ID,
          classId: CLASS_A,
        })
      )?.status
    ).toBe(403);
    expect(
      (
        await assertTeacherAssignedToClassSubject(dbAcademics, downgradedSession, {
          academicSessionId: SESSION_ID,
          classId: CLASS_A,
          subjectId: SUB_MATH,
        })
      )?.status
    ).toBe(403);

    expect(
      await assertClassTeacherAssignedToClass(dbAcademics, activeTeacherSession, {
        academicSessionId: SESSION_ID,
        classId: CLASS_A,
      })
    ).toBeNull();
    expect(
      (
        await assertClassTeacherAssignedToClass(dbAcademics, activeTeacherSession, {
          academicSessionId: SESSION_ID,
          classId: CLASS_B,
        })
      )?.status
    ).toBe(403);
    expect(
      await assertTeacherAssignedToClass(dbAcademics, activeTeacherSession, {
        academicSessionId: SESSION_ID,
        classId: CLASS_B,
      })
    ).toBeNull();
  });
});
