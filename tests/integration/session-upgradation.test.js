import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as createSessionRoute } from '@/app/api/v1/academic-sessions/route';
import { GET as getStudentAttendanceRoute } from '@/app/api/v1/attendance/students/[studentId]/route';
import { POST as studentLoginRoute } from '@/app/api/v1/auth/student/login/route';
import { POST as bulkPromoteRoute } from '@/app/api/v1/enrollments/bulk-promote/route';
import { POST as createEnrollmentRoute } from '@/app/api/v1/enrollments/route';
import { GET as getClassExamResultsRoute } from '@/app/api/v1/examinations/[id]/results/route';
import { GET as listPerformanceRecordsRoute } from '@/app/api/v1/performance/records/route';
import { GET as getStudentResultsRoute } from '@/app/api/v1/performance/students/[studentId]/results/route';
import { GET as getStudentEnrollmentsRoute } from '@/app/api/v1/students/[id]/enrollments/route';
import { POST as createStudentRoute } from '@/app/api/v1/students/route';
import { GET as getStudentTimetableRoute } from '@/app/api/v1/timetable/student/[studentId]/route';
import { hashPassword, hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let dbStudents;
let dbAcademics;
let workerEnvSpy;

const ADMIN_TOKEN = 'upgrade_test_admin_token_123456';
const TEACHER_TOKEN = 'upgrade_test_teacher_token_123456';
const STUDENT_AARAV_ID = '14000000-0000-4000-8000-000000000001';
const STUDENT_ANANYA_ID = '14000000-0000-4000-8000-000000000002';
const CLASS_10_ID = '17000000-0000-4000-8000-000000000002';
const CLASS_11_ID = '17000000-0000-4000-8000-000000000003';

function makeRequest(url, { method = 'GET', token, body } = {}) {
  const headers = new Headers();
  if (token) {
    headers.set('cookie', `sms_session=${token}`);
  }
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('origin', 'http://localhost:3000');
  }
  if (body !== undefined) {
    headers.set('content-type', 'application/json');
  }
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function extractSessionCookie(res) {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/sms_session=([^;]+)/);
  return match ? match[1] : null;
}

describe('Session-End Student Upgradation & Historical Access Integration', () => {
  let oldSessionId = '';
  let newSessionId = '';
  let aaravEnrollmentId = '';
  let ananyaEnrollmentId = '';
  let aaravPasswordHashBefore = '';

  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: false });
    testEnv = {
      ...ctx.env,
      SESSION_SECRET: 'integration_test_session_secret_32chars',
      ENVIRONMENT: 'test',
    };
    dbIdentity = ctx.dbs[D1_BINDINGS.IDENTITY];
    dbStudents = ctx.dbs[D1_BINDINGS.STUDENTS];
    dbAcademics = ctx.dbs[D1_BINDINGS.ACADEMICS];
    workerEnvSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);

    const now = new Date().toISOString();
    oldSessionId = '16000000-0000-4000-8000-000000000002';

    // Seed minimal identity roles, users, and user_roles
    await dbIdentity
      .prepare(
        `INSERT INTO roles (id, name, description) VALUES
           ('10000000-0000-4000-8000-000000000001', 'SUPER_ADMIN', 'Super Admin'),
           ('10000000-0000-4000-8000-000000000002', 'COACHING_ADMIN', 'Coaching Admin'),
           ('10000000-0000-4000-8000-000000000003', 'TEACHER', 'Teacher'),
           ('10000000-0000-4000-8000-000000000004', 'STUDENT', 'Student'),
           ('10000000-0000-4000-8000-000000000005', 'PARENT', 'Parent')`
      )
      .run();

    aaravPasswordHashBefore = await hashPassword('AaravCustomPass#2026');
    await dbIdentity
      .prepare(
        `INSERT INTO users (id, phone_normalized, password_hash, is_active, created_at, updated_at) VALUES
           ('11000000-0000-4000-8000-000000000002', '+919800000002', NULL, 1, ?, ?),
           ('11000000-0000-4000-8000-000000000003', '+919800000003', NULL, 1, ?, ?),
           ('11000000-0000-4000-8000-000000000004', '+919800000004', ?, 1, ?, ?),
           ('11000000-0000-4000-8000-000000000005', '+919800000005', NULL, 1, ?, ?)`
      )
      .bind(now, now, now, now, aaravPasswordHashBefore, now, now, now, now)
      .run();

    await dbIdentity
      .prepare(
        `INSERT INTO user_roles (id, user_id, role_id) VALUES
           (?, '11000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002'),
           (?, '11000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003'),
           (?, '11000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000004'),
           (?, '11000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000004')`
      )
      .bind(crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID())
      .run();

    // Seed minimal academics: active session, classes 9/10/11, subjects ENG/MATH
    await dbAcademics
      .prepare(
        `INSERT INTO academic_sessions (id, name, start_date, end_date, is_active, created_at)
         VALUES (?, '2026-2027', '2026-04-01', '2027-03-31', 1, ?)`
      )
      .bind(oldSessionId, now)
      .run();

    await dbAcademics
      .prepare(
        `INSERT INTO classes (id, name, grade_level, section) VALUES
           ('17000000-0000-4000-8000-000000000001', 'Class 9', 9, NULL),
           (?, 'Class 10', 10, NULL),
           (?, 'Class 11', 11, NULL)`
      )
      .bind(CLASS_10_ID, CLASS_11_ID)
      .run();

    await dbAcademics
      .prepare(
        `INSERT INTO subjects (id, name, code, created_at) VALUES
           ('18000000-0000-4000-8000-000000000001', 'English', 'ENG', ?),
           ('18000000-0000-4000-8000-000000000002', 'Mathematics', 'MATH', ?)`
      )
      .bind(now, now)
      .run();

    // Seed 2 students + active enrollments
    aaravEnrollmentId = crypto.randomUUID();
    ananyaEnrollmentId = crypto.randomUUID();
    await dbStudents
      .prepare(
        `INSERT INTO students (id, user_id, admission_number, full_name, date_of_birth, gender, contact_phone, emergency_contact_name, emergency_contact_phone, lifecycle_status, admission_date, created_at) VALUES
           (?, '11000000-0000-4000-8000-000000000004', 'ADM-2026-001', 'Aarav Sharma', '2011-05-14', 'Male', '+919800000004', 'Parent', '+919800000014', 'ACTIVE', '2026-04-01', ?),
           (?, '11000000-0000-4000-8000-000000000005', 'ADM-2026-002', 'Ananya Sen', '2011-06-20', 'Female', '+919800000005', 'Parent', '+919800000015', 'ACTIVE', '2026-04-01', ?)`
      )
      .bind(STUDENT_AARAV_ID, now, STUDENT_ANANYA_ID, now)
      .run();

    await dbStudents
      .prepare(
        `INSERT INTO enrollments (id, student_id, academic_session_id, class_id, roll_number, enrollment_status, start_date, created_at) VALUES
           (?, ?, ?, ?, '1', 'ACTIVE', '2026-04-01', ?),
           (?, ?, ?, ?, '2', 'ACTIVE', '2026-04-01', ?)`
      )
      .bind(
        aaravEnrollmentId,
        STUDENT_AARAV_ID,
        oldSessionId,
        CLASS_10_ID,
        now,
        ananyaEnrollmentId,
        STUDENT_ANANYA_ID,
        oldSessionId,
        CLASS_10_ID,
        now
      )
      .run();

    const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();
    await dbIdentity
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, active_role, ip_address, user_agent, expires_at, created_at)
         VALUES
           (?, ?, ?, 'COACHING_ADMIN', '127.0.0.1', 'vitest', ?, ?),
           (?, ?, ?, 'TEACHER', '127.0.0.1', 'vitest', ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        '11000000-0000-4000-8000-000000000002',
        await hashSessionToken(ADMIN_TOKEN),
        futureExpiry,
        now,
        crypto.randomUUID(),
        '11000000-0000-4000-8000-000000000003',
        await hashSessionToken(TEACHER_TOKEN),
        futureExpiry,
        now
      )
      .run();

    // Create next academic session (2027-2028) without activating it yet
    const createSessRes = await createSessionRoute(
      makeRequest('http://localhost:3000/api/v1/academic-sessions', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          name: '2027-2028',
          startDate: '2027-04-01',
          endDate: '2028-03-31',
          isActive: false,
        },
      })
    );
    expect(createSessRes.status).toBe(201);
    const createSessJson = await createSessRes.json();
    newSessionId = createSessJson.data.id;
  }, 120_000);

  afterAll(async () => {
    workerEnvSpy?.mockRestore();
    await ctx?.cleanup?.();
  });

  it('rejects non-admin roles on bulk-promote with 403 Forbidden', async () => {
    const res = await bulkPromoteRoute(
      makeRequest('http://localhost:3000/api/v1/enrollments/bulk-promote', {
        method: 'POST',
        token: TEACHER_TOKEN,
        body: {
          sourceSessionId: oldSessionId,
          targetSessionId: newSessionId,
          startDate: '2027-04-01',
          items: [
            {
              enrollmentId: aaravEnrollmentId,
              targetClassId: CLASS_11_ID,
              rollNumber: '1',
              outcome: 'PROMOTED',
            },
          ],
        },
      })
    );
    expect(res.status).toBe(403);
  });

  it('rejects duplicate roll numbers within the same target class with 409 CONFLICT', async () => {
    const res = await bulkPromoteRoute(
      makeRequest('http://localhost:3000/api/v1/enrollments/bulk-promote', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          sourceSessionId: oldSessionId,
          targetSessionId: newSessionId,
          startDate: '2027-04-01',
          items: [
            {
              enrollmentId: aaravEnrollmentId,
              targetClassId: CLASS_11_ID,
              rollNumber: '1',
              outcome: 'PROMOTED',
            },
            {
              enrollmentId: ananyaEnrollmentId,
              targetClassId: CLASS_11_ID,
              rollNumber: '1',
              outcome: 'PROMOTED',
            },
          ],
        },
      })
    );
    expect(res.status).toBe(409);

    // Ensure source enrollments were not modified
    const oldEnr = await dbStudents
      .prepare('SELECT enrollment_status FROM enrollments WHERE id = ?')
      .bind(aaravEnrollmentId)
      .first();
    expect(oldEnr.enrollment_status).toBe('ACTIVE');
  });

  it('upgrades PASS student to upper class and keeps FAIL student in same class with updated rolls and preserved password', async () => {
    const res = await bulkPromoteRoute(
      makeRequest('http://localhost:3000/api/v1/enrollments/bulk-promote', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          sourceSessionId: oldSessionId,
          targetSessionId: newSessionId,
          startDate: '2027-04-01',
          items: [
            {
              enrollmentId: aaravEnrollmentId,
              targetClassId: CLASS_11_ID,
              rollNumber: '5',
              outcome: 'PROMOTED',
            },
            {
              enrollmentId: ananyaEnrollmentId,
              targetClassId: CLASS_10_ID,
              rollNumber: '12',
              outcome: 'REPEATED',
            },
          ],
        },
      })
    );
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.data.totalUpgraded).toBe(2);
    expect(json.data.promotedCount).toBe(1);
    expect(json.data.repeatedCount).toBe(1);

    // Verify old enrollments closed with PROMOTED / REPEATED
    const oldAarav = await dbStudents
      .prepare('SELECT enrollment_status, end_date FROM enrollments WHERE id = ?')
      .bind(aaravEnrollmentId)
      .first();
    const oldAnanya = await dbStudents
      .prepare('SELECT enrollment_status, end_date FROM enrollments WHERE id = ?')
      .bind(ananyaEnrollmentId)
      .first();
    expect(oldAarav.enrollment_status).toBe('PROMOTED');
    expect(oldAarav.end_date).toBe('2027-04-01');
    expect(oldAnanya.enrollment_status).toBe('REPEATED');

    // Verify password hash is untouched
    const aaravStu = await dbStudents
      .prepare('SELECT user_id FROM students WHERE id = ?')
      .bind(STUDENT_AARAV_ID)
      .first();
    const aaravUser = await dbIdentity
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .bind(aaravStu.user_id)
      .first();
    expect(aaravUser.password_hash).toBe(aaravPasswordHashBefore);

    // Activate new session (2027-2028)
    await dbAcademics.prepare('UPDATE academic_sessions SET is_active = 0 WHERE id = ?').bind(oldSessionId).run();
    await dbAcademics.prepare('UPDATE academic_sessions SET is_active = 1 WHERE id = ?').bind(newSessionId).run();

    // Aarav logs in with NEW Class (CLASS_11_ID) + NEW Roll ('5') + SAME Password
    const loginRes = await studentLoginRoute(
      makeRequest('http://localhost:3000/api/v1/auth/student/login', {
        method: 'POST',
        body: {
          classId: CLASS_11_ID,
          rollNumber: '5',
          password: 'AaravCustomPass#2026',
        },
      })
    );
    expect(loginRes.status).toBe(200);
    const aaravToken = extractSessionCookie(loginRes);
    expect(aaravToken).toBeTruthy();

    // Aarav can view all his enrollments (old + new)
    const enrListRes = await getStudentEnrollmentsRoute(
      makeRequest(`http://localhost:3000/api/v1/students/${STUDENT_AARAV_ID}/enrollments`, {
        token: aaravToken,
      }),
      { params: Promise.resolve({ id: STUDENT_AARAV_ID }) }
    );
    expect(enrListRes.status).toBe(200);
    const enrListJson = await enrListRes.json();
    expect(enrListJson.data.length).toBeGreaterThanOrEqual(2);

    // Aarav can view his PREVIOUS session attendance, results, performance, and timetable
    const [attRes, resRes, perfRes, ttRes] = await Promise.all([
      getStudentAttendanceRoute(
        makeRequest(
          `http://localhost:3000/api/v1/attendance/students/${STUDENT_AARAV_ID}?academicSessionId=${oldSessionId}`,
          { token: aaravToken }
        ),
        { params: Promise.resolve({ studentId: STUDENT_AARAV_ID }) }
      ),
      getStudentResultsRoute(
        makeRequest(
          `http://localhost:3000/api/v1/performance/students/${STUDENT_AARAV_ID}/results?academicSessionId=${oldSessionId}`,
          { token: aaravToken }
        ),
        { params: Promise.resolve({ studentId: STUDENT_AARAV_ID }) }
      ),
      listPerformanceRecordsRoute(
        makeRequest(
          `http://localhost:3000/api/v1/performance/records?studentId=${STUDENT_AARAV_ID}&academicSessionId=${oldSessionId}`,
          { token: aaravToken }
        )
      ),
      getStudentTimetableRoute(
        makeRequest(
          `http://localhost:3000/api/v1/timetable/student/${STUDENT_AARAV_ID}?academicSessionId=${oldSessionId}`,
          { token: aaravToken }
        ),
        { params: Promise.resolve({ studentId: STUDENT_AARAV_ID }) }
      ),
    ]);

    expect(attRes.status).toBe(200);
    expect(resRes.status).toBe(200);
    expect(perfRes.status).toBe(200);
    expect(ttRes.status).toBe(200);

    // Aarav CANNOT view another student's previous session data (403 Forbidden)
    const otherAttRes = await getStudentAttendanceRoute(
      makeRequest(
        `http://localhost:3000/api/v1/attendance/students/${STUDENT_ANANYA_ID}?academicSessionId=${oldSessionId}`,
        { token: aaravToken }
      ),
      { params: Promise.resolve({ studentId: STUDENT_ANANYA_ID }) }
    );
    expect(otherAttRes.status).toBe(403);
  });

  it('verifies 2025-2026 mock pass/fail students via published exam results, upgrades pass to Class 10, repeats fail in Class 9, and preserves login & history', async () => {
    const dbPerformance = ctx.dbs[D1_BINDINGS.PERFORMANCE];
    const CLASS_9_ID = '17000000-0000-4000-8000-000000000001';
    const SUBJECT_ENG_ID = '18000000-0000-4000-8000-000000000001';
    const SUBJECT_MATH_ID = '18000000-0000-4000-8000-000000000002';

    // Lookup existing 2025-2026 session from seeds (or create if absent)
    const existing2526 = await dbAcademics
      .prepare(`SELECT id FROM academic_sessions WHERE name = '2025-2026' LIMIT 1`)
      .first();
    let session2526Id = existing2526?.id;
    if (!session2526Id) {
      const sess2526Res = await createSessionRoute(
        makeRequest('http://localhost:3000/api/v1/academic-sessions', {
          method: 'POST',
          token: ADMIN_TOKEN,
          body: {
            name: '2025-2026',
            startDate: '2025-04-01',
            endDate: '2026-03-31',
            isActive: false,
          },
        })
      );
      expect(sess2526Res.status).toBe(201);
      session2526Id = (await sess2526Res.json()).data.id;
    }

    // Create 4 mock students in 2025-2026 Class 9 (2 will PASS, 2 will FAIL)
    const mockStudents = [
      { name: 'Rohan Das', adm: 'ADM-2526-01', dob: '2010-05-10', pw: 'FixturePass2026One!', phone: '+919811100001', roll: '1', eng: 84, math: 91, expectPass: true },
      { name: 'Sneha Roy', adm: 'ADM-2526-02', dob: '2010-08-15', pw: 'FixturePass2026Two!', phone: '+919811100002', roll: '2', eng: 78, math: 82, expectPass: true },
      { name: 'Arjun Paul', adm: 'ADM-2526-03', dob: '2010-03-19', pw: 'FixturePass2026Three!', phone: '+919811100003', roll: '3', eng: 52, math: 22, expectPass: false },
      { name: 'Priya Mondal', adm: 'ADM-2526-04', dob: '2010-07-04', pw: 'FixturePass2026Four!', phone: '+919811100004', roll: '4', eng: 45, math: 18, expectPass: false },
    ];

    const createdStudents = [];
    for (const st of mockStudents) {
      const stuRes = await createStudentRoute(
        makeRequest('http://localhost:3000/api/v1/students', {
          method: 'POST',
          token: ADMIN_TOKEN,
          body: {
            admissionNumber: st.adm,
            fullName: st.name,
            dateOfBirth: st.dob,
            gender: 'Male',
            contactPhone: st.phone,
            emergencyContactName: 'Parent',
            emergencyContactPhone: st.phone,
            admissionDate: '2025-04-01',
            lifecycleStatus: 'ACTIVE',
            autoCreateLogin: true,
          },
        })
      );
      const stuJson = await stuRes.json();
      expect(stuRes.status, JSON.stringify(stuJson)).toBe(201);
      const stuData = stuJson.data;
      await dbIdentity.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        .bind(await hashPassword(st.pw), stuData.userId).run();

      const enrRes = await createEnrollmentRoute(
        makeRequest('http://localhost:3000/api/v1/enrollments', {
          method: 'POST',
          token: ADMIN_TOKEN,
          body: {
            studentId: stuData.id,
            academicSessionId: session2526Id,
            classId: CLASS_9_ID,
            rollNumber: st.roll,
            startDate: '2025-04-01',
          },
        })
      );
      expect(enrRes.status).toBe(201);
      const enrData = (await enrRes.json()).data;

      createdStudents.push({
        ...st,
        studentId: stuData.id,
        enrollmentId: enrData.id,
      });
    }

    // Seed published 2025-2026 Final Exam + subjects + marks
    const examId = crypto.randomUUID();
    const esEngId = crypto.randomUUID();
    const esMathId = crypto.randomUUID();
    await dbPerformance
      .prepare(
        `INSERT INTO examinations (id, academic_session_id, name, exam_type, start_date, end_date, is_published, created_at)
         VALUES (?, ?, '2025-2026 Annual Exam', 'FINAL', '2026-02-15', '2026-02-25', 1, '2026-02-01T00:00:00.000Z')`
      )
      .bind(examId, session2526Id)
      .run();

    await dbPerformance
      .prepare(
        `INSERT INTO exam_subjects (id, examination_id, class_id, subject_id, exam_date, max_marks, passing_marks)
         VALUES
           (?, ?, ?, ?, '2026-02-16', 100, 35),
           (?, ?, ?, ?, '2026-02-18', 100, 35)`
      )
      .bind(esEngId, examId, CLASS_9_ID, SUBJECT_ENG_ID, esMathId, examId, CLASS_9_ID, SUBJECT_MATH_ID)
      .run();

    for (const st of createdStudents) {
      await dbPerformance
        .prepare(
          `INSERT INTO exam_marks (id, exam_subject_id, enrollment_id, marks_obtained, is_absent, created_at)
           VALUES
             (?, ?, ?, ?, 0, '2026-03-01T00:00:00.000Z'),
             (?, ?, ?, ?, 0, '2026-03-01T00:00:00.000Z')`
        )
        .bind(
          crypto.randomUUID(),
          esEngId,
          st.enrollmentId,
          st.eng,
          crypto.randomUUID(),
          esMathId,
          st.enrollmentId,
          st.math
        )
        .run();
    }

    // Verify class exam results identify 2 PASS and 2 FAIL students
    const classRes = await getClassExamResultsRoute(
      makeRequest(`http://localhost:3000/api/v1/examinations/${examId}/results?classId=${CLASS_9_ID}`, {
        token: ADMIN_TOKEN,
      }),
      { params: Promise.resolve({ id: examId }) }
    );
    expect(classRes.status).toBe(200);
    const classResultsJson = await classRes.json();
    const resultRows = classResultsJson.data.results;
    expect(resultRows.length).toBe(4);

    const passByStudentId = new Map(resultRows.map((r) => [r.studentId, Boolean(r.overallPassed)]));
    for (const st of createdStudents) {
      expect(passByStudentId.get(st.studentId)).toBe(st.expectPass);
    }

    // Upgrade 2025-2026 Class 9 into currently active session (newSessionId):
    // PASS -> Class 10 (PROMOTED), rolls '101', '102'
    // FAIL -> Class 9 (REPEATED), rolls '1', '2'
    let passRoll = 101;
    let failRoll = 1;
    const upgradeItems = createdStudents.map((st) => {
      const passed = passByStudentId.get(st.studentId);
      return {
        enrollmentId: st.enrollmentId,
        targetClassId: passed ? CLASS_10_ID : CLASS_9_ID,
        rollNumber: passed ? String(passRoll++) : String(failRoll++),
        outcome: passed ? 'PROMOTED' : 'REPEATED',
      };
    });

    const upgradeRes = await bulkPromoteRoute(
      makeRequest('http://localhost:3000/api/v1/enrollments/bulk-promote', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          sourceSessionId: session2526Id,
          targetSessionId: newSessionId,
          startDate: '2026-04-01',
          items: upgradeItems,
        },
      })
    );
    expect(upgradeRes.status).toBe(201);
    const upgradeJson = await upgradeRes.json();
    expect(upgradeJson.data.totalUpgraded).toBe(4);
    expect(upgradeJson.data.promotedCount).toBe(2);
    expect(upgradeJson.data.repeatedCount).toBe(2);

    // Promoted PASS student (Rohan Das) logs in to Class 10 with new roll '101' and same password 'FixturePass2026One!'
    const rohanLogin = await studentLoginRoute(
      makeRequest('http://localhost:3000/api/v1/auth/student/login', {
        method: 'POST',
        body: { classId: CLASS_10_ID, rollNumber: '101', password: 'FixturePass2026One!' },
      })
    );
    expect(rohanLogin.status).toBe(200);
    const rohanToken = extractSessionCookie(rohanLogin);

    // Repeated FAIL student (Arjun Paul) logs in to Class 9 with updated roll '1' and same password 'FixturePass2026Three!'
    const arjunLogin = await studentLoginRoute(
      makeRequest('http://localhost:3000/api/v1/auth/student/login', {
        method: 'POST',
        body: { classId: CLASS_9_ID, rollNumber: '1', password: 'FixturePass2026Three!' },
      })
    );
    expect(arjunLogin.status).toBe(200);
    const arjunToken = extractSessionCookie(arjunLogin);

    // Both students can view their 2025-2026 historical exam results
    const rohanOldRes = await getStudentResultsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/performance/students/${createdStudents[0].studentId}/results?academicSessionId=${session2526Id}`,
        { token: rohanToken }
      ),
      { params: Promise.resolve({ studentId: createdStudents[0].studentId }) }
    );
    expect(rohanOldRes.status).toBe(200);
    const rohanOldJson = await rohanOldRes.json();
    expect(rohanOldJson.data.results.length).toBe(1);
    expect(rohanOldJson.data.results[0].overallPassed).toBe(true);

    const arjunOldRes = await getStudentResultsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/performance/students/${createdStudents[2].studentId}/results?academicSessionId=${session2526Id}`,
        { token: arjunToken }
      ),
      { params: Promise.resolve({ studentId: createdStudents[2].studentId }) }
    );
    expect(arjunOldRes.status).toBe(200);
    const arjunOldJson = await arjunOldRes.json();
    expect(arjunOldJson.data.results.length).toBe(1);
    expect(arjunOldJson.data.results[0].overallPassed).toBe(false);
  });
});
