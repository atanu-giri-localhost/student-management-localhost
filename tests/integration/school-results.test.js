import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  GET as listSchoolResultsRoute,
  POST as createSchoolResultRoute,
} from '@/app/api/v1/school-results/route';
import {
  DELETE as deleteSchoolResultRoute,
  GET as getSchoolResultRoute,
  PATCH as updateSchoolResultRoute,
} from '@/app/api/v1/school-results/[id]/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let dbAcademics;
let dbStudents;
let dbPerformance;
let workerEnvSpy;

const SESSION_SECRET = 'integration_test_school_results_32chars';

const TOK_SUPER = 'sr_super_tok_123456';
const TOK_ADMIN = 'sr_admin_tok_123456';
const TOK_CLASS_T = 'sr_classt_tok_123456';
const TOK_REG_T = 'sr_regt_tok_123456';
const TOK_PARENT = 'sr_parent_tok_123456';
const TOK_STUDENT_A = 'sr_studenta_tok_123456';

const ROLE_SUPER = '10000000-0000-4000-8000-000000000001';
const ROLE_ADMIN = '10000000-0000-4000-8000-000000000002';
const ROLE_TEACHER = '10000000-0000-4000-8000-000000000003';
const ROLE_STUDENT = '10000000-0000-4000-8000-000000000004';
const ROLE_PARENT = '10000000-0000-4000-8000-000000000005';

const USER_SUPER = '11000000-0000-4000-8000-000000000001';
const USER_ADMIN = '11000000-0000-4000-8000-000000000002';
const USER_CLASS_T = '11000000-0000-4000-8000-000000000003';
const USER_REG_T = '11000000-0000-4000-8000-000000000004';
const USER_PARENT = '11000000-0000-4000-8000-000000000005';
const USER_STUDENT_A = '11000000-0000-4000-8000-000000000006';

const SESSION_ID = '16000000-0000-4000-8000-000000000001';
const CLASS_A = '17000000-0000-4000-8000-000000000001';
const CLASS_B = '17000000-0000-4000-8000-000000000002';
const CLASS_C = '17000000-0000-4000-8000-000000000003';
const SUB_MATH = '18000000-0000-4000-8000-000000000001';

const TEACHER_CLASS_A = '1b000000-0000-4000-8000-000000000001';
const TEACHER_REG_B = '1b000000-0000-4000-8000-000000000002';
const PARENT_PROFILE = '15000000-0000-4000-8000-000000000001';

const STUDENT_A = '14000000-0000-4000-8000-000000000001';
const STUDENT_B = '14000000-0000-4000-8000-000000000002';
const STUDENT_C = '14000000-0000-4000-8000-000000000003';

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

describe('School Results Integration Tests (DB_PERFORMANCE)', () => {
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
           (?, 'SUPER_ADMIN', 'Super Admin'),
           (?, 'COACHING_ADMIN', 'Coaching Admin'),
           (?, 'TEACHER', 'Teacher'),
           (?, 'STUDENT', 'Student'),
           (?, 'PARENT', 'Parent')`
      )
      .bind(ROLE_SUPER, ROLE_ADMIN, ROLE_TEACHER, ROLE_STUDENT, ROLE_PARENT)
      .run();

    for (const [uid, phone, rid, tok, activeRole] of [
      [USER_SUPER, '+919920000001', ROLE_SUPER, TOK_SUPER, 'SUPER_ADMIN'],
      [USER_ADMIN, '+919920000002', ROLE_ADMIN, TOK_ADMIN, 'COACHING_ADMIN'],
      [USER_CLASS_T, '+919920000003', ROLE_TEACHER, TOK_CLASS_T, 'TEACHER'],
      [USER_REG_T, '+919920000004', ROLE_TEACHER, TOK_REG_T, 'TEACHER'],
      [USER_PARENT, '+919920000005', ROLE_PARENT, TOK_PARENT, 'PARENT'],
      [USER_STUDENT_A, '+919920000006', ROLE_STUDENT, TOK_STUDENT_A, 'STUDENT'],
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
        .prepare('INSERT INTO subjects (id, name, code, created_at) VALUES (?, ?, ?, ?)')
        .bind(SUB_MATH, 'Mathematics', 'MATH', now),
      dbAcademics
        .prepare(
          `INSERT INTO teacher_profiles (id, user_id, employee_code, full_name, joining_date, employment_status, created_at) VALUES
             (?, ?, 'EMP-CA', 'Class Teacher A', '2025-01-01', 'ACTIVE', ?),
             (?, ?, 'EMP-RB', 'Regular Teacher B', '2025-01-01', 'ACTIVE', ?)`
        )
        .bind(TEACHER_CLASS_A, USER_CLASS_T, now, TEACHER_REG_B, USER_REG_T, now),
      dbAcademics
        .prepare(
          `INSERT INTO teacher_assignments (id, teacher_profile_id, academic_session_id, class_id, subject_id, responsibility_category, created_at) VALUES
             (?, ?, ?, ?, ?, 'CLASS_TEACHER', ?),
             (?, ?, ?, ?, ?, 'REGULAR_TEACHER', ?)`
        )
        .bind(
          crypto.randomUUID(), TEACHER_CLASS_A, SESSION_ID, CLASS_A, SUB_MATH, now,
          crypto.randomUUID(), TEACHER_REG_B, SESSION_ID, CLASS_B, SUB_MATH, now
        ),
    ]);

    await dbStudents.batch([
      dbStudents
        .prepare(
          `INSERT INTO students (id, user_id, admission_number, full_name, date_of_birth, gender, emergency_contact_name, emergency_contact_phone, lifecycle_status, admission_date, created_at, updated_at) VALUES
             (?, ?, 'SR-A1', 'Aarav A', '2011-01-01', 'Male', 'Parent A', '+919920000005', 'ACTIVE', '2026-04-01', ?, ?),
             (?, NULL, 'SR-B1', 'Diya B', '2011-02-02', 'Female', 'Parent B', '+919920000099', 'ACTIVE', '2026-04-01', ?, ?),
             (?, NULL, 'SR-C1', 'Kabir C', '2011-03-03', 'Male', 'Parent C', '+919920000098', 'ACTIVE', '2026-04-01', ?, ?)`
        )
        .bind(STUDENT_A, USER_STUDENT_A, now, now, STUDENT_B, now, now, STUDENT_C, now, now),
      dbStudents
        .prepare(
          `INSERT INTO parent_profiles (id, user_id, full_name, phone_normalized, relationship_type, created_at)
           VALUES (?, ?, 'Parent A', '+919920000005', 'Father', ?)`
        )
        .bind(PARENT_PROFILE, USER_PARENT, now),
      // VERIFIED link to STUDENT_A, PENDING link to STUDENT_B
      dbStudents
        .prepare(
          `INSERT INTO parent_students (id, parent_profile_id, student_id, is_primary, verification_status, created_at) VALUES
             (?, ?, ?, 1, 'VERIFIED', ?),
             (?, ?, ?, 0, 'PENDING', ?)`
        )
        .bind(
          crypto.randomUUID(), PARENT_PROFILE, STUDENT_A, now,
          crypto.randomUUID(), PARENT_PROFILE, STUDENT_B, now
        ),
      dbStudents
        .prepare(
          `INSERT INTO enrollments (id, student_id, academic_session_id, class_id, roll_number, enrollment_status, start_date, created_at) VALUES
             (?, ?, ?, ?, '01', 'ACTIVE', '2026-04-01', ?),
             (?, ?, ?, ?, '01', 'ACTIVE', '2026-04-01', ?),
             (?, ?, ?, ?, '01', 'ACTIVE', '2026-04-01', ?)`
        )
        .bind(
          crypto.randomUUID(), STUDENT_A, SESSION_ID, CLASS_A, now,
          crypto.randomUUID(), STUDENT_B, SESSION_ID, CLASS_B, now,
          crypto.randomUUID(), STUDENT_C, SESSION_ID, CLASS_C, now
        ),
    ]);

    await dbPerformance
      .prepare(
        `INSERT INTO grading_scales (id, academic_session_id, name, grade_label, min_percentage, max_percentage, grade_point, is_passing, effective_from, is_active, created_at) VALUES
           (?, ?, 'School Scale', 'A+', 90, 100, 10, 1, '2026-04-01', 1, ?),
           (?, ?, 'School Scale', 'A', 75, 89.99, 9, 1, '2026-04-01', 1, ?),
           (?, ?, 'School Scale', 'B', 50, 74.99, 7, 1, '2026-04-01', 1, ?)`
      )
      .bind(
        crypto.randomUUID(), SESSION_ID, now,
        crypto.randomUUID(), SESSION_ID, now,
        crypto.randomUUID(), SESSION_ID, now
      )
      .run();
  }, 120_000);

  afterAll(async () => {
    workerEnvSpy?.mockRestore();
    await ctx?.cleanup?.();
  });

  it('supports admin CRUD with auto total/%/grade, audit_outbox rows, duplicate 409, and enforces role write isolation', async () => {
    // COACHING_ADMIN creates Student A result with one absent subject (0/100 + 80/100 + 80/100 = 160/300 = 53.33% -> B)
    const createARes = await createSchoolResultRoute(
      makeReq('http://localhost:3000/api/v1/school-results', {
        method: 'POST',
        token: TOK_ADMIN,
        body: {
          academicSessionId: SESSION_ID,
          classId: CLASS_A,
          studentId: STUDENT_A,
          schoolName: 'City Public School',
          examName: 'Mid Term 2026',
          termType: 'HALF_YEARLY',
          examDate: '2026-09-20',
          subjects: [
            { subjectName: 'Mathematics', marksObtained: 80, maxMarks: 100, isAbsent: false },
            { subjectName: 'Science', marksObtained: 80, maxMarks: 100, isAbsent: false },
            { subjectName: 'English', marksObtained: null, maxMarks: 100, isAbsent: true },
          ],
        },
      })
    );
    expect(createARes.status).toBe(201);
    const resultA = (await createARes.json()).data;
    expect(resultA).toMatchObject({
      totalObtained: 160,
      totalMax: 300,
      percentage: 53.33,
      gradeLabel: 'B',
      recordedByUserId: USER_ADMIN,
    });

    // Duplicate (enrollment_id, term_type, exam_name) case-insensitive -> 409
    const dupRes = await createSchoolResultRoute(
      makeReq('http://localhost:3000/api/v1/school-results', {
        method: 'POST',
        token: TOK_ADMIN,
        body: {
          academicSessionId: SESSION_ID,
          classId: CLASS_A,
          studentId: STUDENT_A,
          examName: 'mid term 2026',
          termType: 'HALF_YEARLY',
          subjects: [{ subjectName: 'Math', marksObtained: 50, maxMarks: 100 }],
        },
      })
    );
    expect(dupRes.status).toBe(409);

    // SUPER_ADMIN creates Student B and Student C results, updates Student A (recomputing totals & grade), deletes Student C
    const createBRes = await createSchoolResultRoute(
      makeReq('http://localhost:3000/api/v1/school-results', {
        method: 'POST',
        token: TOK_SUPER,
        body: {
          academicSessionId: SESSION_ID,
          classId: CLASS_B,
          studentId: STUDENT_B,
          examName: 'Mid Term 2026',
          termType: 'HALF_YEARLY',
          subjects: [{ subjectName: 'Science', marksObtained: 95, maxMarks: 100 }],
        },
      })
    );
    expect(createBRes.status).toBe(201);
    const resultB = (await createBRes.json()).data;
    expect(resultB.gradeLabel).toBe('A+');

    const createCRes = await createSchoolResultRoute(
      makeReq('http://localhost:3000/api/v1/school-results', {
        method: 'POST',
        token: TOK_SUPER,
        body: {
          academicSessionId: SESSION_ID,
          classId: CLASS_C,
          studentId: STUDENT_C,
          examName: 'Unit Test 1',
          termType: 'UNIT_TEST',
          subjects: [{ subjectName: 'Math', marksObtained: 78, maxMarks: 100 }],
        },
      })
    );
    expect(createCRes.status).toBe(201);
    const resultC = (await createCRes.json()).data;

    // PATCH recalculates totals, percentage, and derived grade
    const patchARes = await updateSchoolResultRoute(
      makeReq(`http://localhost:3000/api/v1/school-results/${resultA.id}`, {
        method: 'PATCH',
        token: TOK_SUPER,
        body: {
          subjects: [
            { subjectName: 'Mathematics', marksObtained: 90, maxMarks: 100 },
            { subjectName: 'Science', marksObtained: 70, maxMarks: 100 },
          ],
        },
      }),
      { params: Promise.resolve({ id: resultA.id }) }
    );
    expect(patchARes.status).toBe(200);
    expect((await patchARes.json()).data).toMatchObject({
      totalObtained: 160,
      totalMax: 200,
      percentage: 80,
      gradeLabel: 'A',
      updatedByUserId: USER_SUPER,
    });

    // Non-admins get 403 on POST/PATCH/DELETE
    for (const [label, tok] of [
      ['CLASS_TEACHER', TOK_CLASS_T],
      ['REGULAR_TEACHER', TOK_REG_T],
      ['PARENT', TOK_PARENT],
      ['STUDENT', TOK_STUDENT_A],
    ]) {
      expect(
        (
          await createSchoolResultRoute(
            makeReq('http://localhost:3000/api/v1/school-results', {
              method: 'POST',
              token: tok,
              body: {
                academicSessionId: SESSION_ID,
                classId: CLASS_A,
                studentId: STUDENT_A,
                examName: 'Unauthorized Exam',
                termType: 'OTHER',
                subjects: [{ subjectName: 'Math', marksObtained: 50, maxMarks: 100 }],
              },
            })
          )
        ).status,
        `POST ${label}`
      ).toBe(403);
      expect(
        (
          await updateSchoolResultRoute(
            makeReq(`http://localhost:3000/api/v1/school-results/${resultA.id}`, {
              method: 'PATCH',
              token: tok,
              body: { examName: 'Nope' },
            }),
            { params: Promise.resolve({ id: resultA.id }) }
          )
        ).status,
        `PATCH ${label}`
      ).toBe(403);
      expect(
        (
          await deleteSchoolResultRoute(
            makeReq(`http://localhost:3000/api/v1/school-results/${resultC.id}`, {
              method: 'DELETE',
              token: tok,
            }),
            { params: Promise.resolve({ id: resultC.id }) }
          )
        ).status,
        `DELETE ${label}`
      ).toBe(403);
    }

    // Read isolation: STUDENT sees own only (stripped staff IDs), 403 on others
    const stuList = await listSchoolResultsRoute(
      makeReq('http://localhost:3000/api/v1/school-results', { token: TOK_STUDENT_A })
    );
    expect(stuList.status).toBe(200);
    const stuRows = (await stuList.json()).data;
    expect(stuRows.map((r) => r.id)).toEqual([resultA.id]);
    expect('recordedByUserId' in stuRows[0]).toBe(false);
    expect(
      (
        await listSchoolResultsRoute(
          makeReq(`http://localhost:3000/api/v1/school-results?studentId=${STUDENT_B}`, {
            token: TOK_STUDENT_A,
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getSchoolResultRoute(
          makeReq(`http://localhost:3000/api/v1/school-results/${resultB.id}`, {
            token: TOK_STUDENT_A,
          }),
          { params: Promise.resolve({ id: resultB.id }) }
        )
      ).status
    ).toBe(403);

    // Read isolation: PARENT sees VERIFIED linked child only (403 on PENDING/unlinked)
    const parList = await listSchoolResultsRoute(
      makeReq('http://localhost:3000/api/v1/school-results', { token: TOK_PARENT })
    );
    expect(parList.status).toBe(200);
    const parRows = (await parList.json()).data;
    expect(parRows.map((r) => r.id)).toEqual([resultA.id]);
    expect('recordedByUserId' in parRows[0]).toBe(false);
    expect(
      (
        await getSchoolResultRoute(
          makeReq(`http://localhost:3000/api/v1/school-results/${resultB.id}`, {
            token: TOK_PARENT,
          }),
          { params: Promise.resolve({ id: resultB.id }) }
        )
      ).status
    ).toBe(403);

    // Read isolation: BOTH CLASS_TEACHER and REGULAR_TEACHER see assigned class(es) only
    const ctList = await listSchoolResultsRoute(
      makeReq('http://localhost:3000/api/v1/school-results', { token: TOK_CLASS_T })
    );
    expect(ctList.status).toBe(200);
    expect((await ctList.json()).data.map((r) => r.id)).toEqual([resultA.id]);
    expect(
      (
        await getSchoolResultRoute(
          makeReq(`http://localhost:3000/api/v1/school-results/${resultB.id}`, {
            token: TOK_CLASS_T,
          }),
          { params: Promise.resolve({ id: resultB.id }) }
        )
      ).status
    ).toBe(403);

    const rtList = await listSchoolResultsRoute(
      makeReq('http://localhost:3000/api/v1/school-results', { token: TOK_REG_T })
    );
    expect(rtList.status).toBe(200);
    const rtRows = (await rtList.json()).data;
    expect(rtRows.map((r) => r.id)).toEqual([resultB.id]);
    expect(rtRows[0].recordedByUserId).toBe(USER_SUPER);
    expect(
      (
        await listSchoolResultsRoute(
          makeReq(`http://localhost:3000/api/v1/school-results?classId=${CLASS_C}`, {
            token: TOK_REG_T,
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getSchoolResultRoute(
          makeReq(`http://localhost:3000/api/v1/school-results/${resultC.id}`, {
            token: TOK_REG_T,
          }),
          { params: Promise.resolve({ id: resultC.id }) }
        )
      ).status
    ).toBe(403);

    // SUPER_ADMIN deletes resultC and verify audit_outbox CREATE/UPDATE/DELETE rows
    const delRes = await deleteSchoolResultRoute(
      makeReq(`http://localhost:3000/api/v1/school-results/${resultC.id}`, {
        method: 'DELETE',
        token: TOK_SUPER,
      }),
      { params: Promise.resolve({ id: resultC.id }) }
    );
    expect(delRes.status).toBe(200);
    expect((await delRes.json()).data).toEqual({ id: resultC.id, deleted: true });

    const outboxActions = await dbPerformance
      .prepare(
        `SELECT action, entity_id FROM audit_outbox
         WHERE entity_type = 'SCHOOL_RESULT'
         ORDER BY created_at ASC`
      )
      .all();
    const actionSet = new Set((outboxActions.results || []).map((r) => r.action));
    expect(actionSet.has('CREATE')).toBe(true);
    expect(actionSet.has('UPDATE')).toBe(true);
    expect(actionSet.has('DELETE')).toBe(true);
  });
});
