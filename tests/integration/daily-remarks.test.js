import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as bulkCreateRemarksRoute } from '@/app/api/v1/performance/records/bulk/route';
import { GET as listRemarksRoute } from '@/app/api/v1/performance/records/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let dbStudents;
let dbAcademics;
let workerEnvSpy;

const TEACHER_1_TOKEN = 'dr_teacher_1_token_123456';
const TEACHER_2_TOKEN = 'dr_teacher_2_token_123456';
const PARENT_1_TOKEN = 'dr_parent_1_token_123456';
const PARENT_2_TOKEN = 'dr_parent_2_token_123456';

const SESSION_ID = '16000000-0000-4000-8000-000000000002';
const CLASS_9_ID = '17000000-0000-4000-8000-000000000001';
const CLASS_10_ID = '17000000-0000-4000-8000-000000000002';
const SUBJECT_MATH_ID = '18000000-0000-4000-8000-000000000002';

const TEACHER_1_PROFILE_ID = '21000000-0000-4000-8000-000000000001';
const TEACHER_2_PROFILE_ID = '21000000-0000-4000-8000-000000000002';
const STUDENT_1_ID = '22000000-0000-4000-8000-000000000001';
const STUDENT_2_ID = '22000000-0000-4000-8000-000000000002';
const PARENT_1_PROFILE_ID = '23000000-0000-4000-8000-000000000001';
const PARENT_2_PROFILE_ID = '23000000-0000-4000-8000-000000000002';

function makeRequest(url, { method = 'GET', token, body } = {}) {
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

describe('Daily Class Remarks (Teacher -> Parent) Integration', () => {
  let enr1Id = '';
  let enr2Id = '';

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
    const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();

    await dbIdentity
      .prepare(
        `INSERT INTO roles (id, name, description) VALUES
           ('10000000-0000-4000-8000-000000000003', 'TEACHER', 'Teacher'),
           ('10000000-0000-4000-8000-000000000005', 'PARENT', 'Parent')`
      )
      .run();

    const users = [
      ['11000000-0000-4000-8000-000000000003', '+919800000003', '10000000-0000-4000-8000-000000000003', TEACHER_1_TOKEN, 'TEACHER'],
      ['11000000-0000-4000-8000-000000000004', '+919800000004', '10000000-0000-4000-8000-000000000003', TEACHER_2_TOKEN, 'TEACHER'],
      ['11000000-0000-4000-8000-000000000006', '+919800000006', '10000000-0000-4000-8000-000000000005', PARENT_1_TOKEN, 'PARENT'],
      ['11000000-0000-4000-8000-000000000007', '+919800000007', '10000000-0000-4000-8000-000000000005', PARENT_2_TOKEN, 'PARENT'],
    ];

    for (const [uid, phone, rid, tok, activeRole] of users) {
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
        .bind(crypto.randomUUID(), uid, await hashSessionToken(tok), activeRole, futureExpiry, now)
        .run();
    }

    await dbAcademics
      .prepare(
        `INSERT INTO academic_sessions (id, name, start_date, end_date, is_active, created_at)
         VALUES (?, '2026-2027', '2026-04-01', '2027-03-31', 1, ?)`
      )
      .bind(SESSION_ID, now)
      .run();

    await dbAcademics
      .prepare(
        `INSERT INTO classes (id, name, grade_level, section) VALUES
           (?, 'Class 9', 9, NULL),
           (?, 'Class 10', 10, NULL)`
      )
      .bind(CLASS_9_ID, CLASS_10_ID)
      .run();

    await dbAcademics
      .prepare(`INSERT INTO subjects (id, name, code, created_at) VALUES (?, 'Mathematics', 'MATH', ?)`)
      .bind(SUBJECT_MATH_ID, now)
      .run();

    await dbAcademics
      .prepare(
        `INSERT INTO class_subjects (id, academic_session_id, class_id, subject_id)
         VALUES (?, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), SESSION_ID, CLASS_9_ID, SUBJECT_MATH_ID)
      .run();

    await dbAcademics
      .prepare(
        `INSERT INTO teacher_profiles (id, user_id, employee_code, full_name, joining_date, employment_status, created_at) VALUES
           (?, '11000000-0000-4000-8000-000000000003', 'EMP-001', 'Prof. Amit Roy', '2025-04-01', 'ACTIVE', ?),
           (?, '11000000-0000-4000-8000-000000000004', 'EMP-002', 'Ms. Neha Sen', '2025-04-01', 'ACTIVE', ?)`
      )
      .bind(TEACHER_1_PROFILE_ID, now, TEACHER_2_PROFILE_ID, now)
      .run();

    // Teacher 1 assigned to Class 9 Math; Teacher 2 assigned to Class 10 Math
    await dbAcademics
      .prepare(
        `INSERT INTO teacher_assignments (id, teacher_profile_id, academic_session_id, class_id, subject_id, responsibility_category, created_at) VALUES
           (?, ?, ?, ?, ?, 'REGULAR_TEACHER', ?),
           (?, ?, ?, ?, ?, 'REGULAR_TEACHER', ?)`
      )
      .bind(
        crypto.randomUUID(),
        TEACHER_1_PROFILE_ID,
        SESSION_ID,
        CLASS_9_ID,
        SUBJECT_MATH_ID,
        now,
        crypto.randomUUID(),
        TEACHER_2_PROFILE_ID,
        SESSION_ID,
        CLASS_10_ID,
        SUBJECT_MATH_ID,
        now
      )
      .run();

    enr1Id = crypto.randomUUID();
    enr2Id = crypto.randomUUID();
    await dbStudents
      .prepare(
        `INSERT INTO students (id, user_id, admission_number, full_name, date_of_birth, gender, contact_phone, emergency_contact_name, emergency_contact_phone, lifecycle_status, admission_date, created_at) VALUES
           (?, NULL, 'ADM-DR-1', 'Rohan Das', '2011-05-14', 'Male', '+919800000010', 'Parent One', '+919800000006', 'ACTIVE', '2026-04-01', ?),
           (?, NULL, 'ADM-DR-2', 'Sneha Roy', '2011-06-20', 'Female', '+919800000011', 'Parent Two', '+919800000007', 'ACTIVE', '2026-04-01', ?)`
      )
      .bind(STUDENT_1_ID, now, STUDENT_2_ID, now)
      .run();

    await dbStudents
      .prepare(
        `INSERT INTO enrollments (id, student_id, academic_session_id, class_id, roll_number, enrollment_status, start_date, created_at) VALUES
           (?, ?, ?, ?, '1', 'ACTIVE', '2026-04-01', ?),
           (?, ?, ?, ?, '2', 'ACTIVE', '2026-04-01', ?)`
      )
      .bind(enr1Id, STUDENT_1_ID, SESSION_ID, CLASS_9_ID, now, enr2Id, STUDENT_2_ID, SESSION_ID, CLASS_9_ID, now)
      .run();

    await dbStudents
      .prepare(
        `INSERT INTO parent_profiles (id, user_id, full_name, phone_normalized, relationship_type, created_at) VALUES
           (?, '11000000-0000-4000-8000-000000000006', 'Parent One', '+919800000006', 'Father', ?),
           (?, '11000000-0000-4000-8000-000000000007', 'Parent Two', '+919800000007', 'Mother', ?)`
      )
      .bind(PARENT_1_PROFILE_ID, now, PARENT_2_PROFILE_ID, now)
      .run();

    await dbStudents
      .prepare(
        `INSERT INTO parent_students (id, parent_profile_id, student_id, is_primary, verification_status) VALUES
           (?, ?, ?, 1, 'VERIFIED'),
           (?, ?, ?, 1, 'VERIFIED')`
      )
      .bind(crypto.randomUUID(), PARENT_1_PROFILE_ID, STUDENT_1_ID, crypto.randomUUID(), PARENT_2_PROFILE_ID, STUDENT_2_ID)
      .run();
  }, 120_000);

  afterAll(async () => {
    workerEnvSpy?.mockRestore();
    await ctx?.cleanup?.();
  });

  it('allows assigned Teacher to save daily class remarks in bulk, blocks unassigned Teacher, and exposes hydrated remarks to verified Parent only', async () => {
    // Unassigned Teacher 2 (assigned to Class 10) cannot post remarks for Class 9 (403)
    const forbiddenRes = await bulkCreateRemarksRoute(
      makeRequest('http://localhost:3000/api/v1/performance/records/bulk', {
        method: 'POST',
        token: TEACHER_2_TOKEN,
        body: {
          classId: CLASS_9_ID,
          subjectId: SUBJECT_MATH_ID,
          evaluationDate: '2026-12-01',
          category: 'GENERAL',
          entries: [{ enrollmentId: enr1Id, remarks: 'Should be blocked' }],
        },
      })
    );
    expect(forbiddenRes.status).toBe(403);

    // Assigned Teacher 1 saves daily remarks for both Class 9 students
    const bulkRes = await bulkCreateRemarksRoute(
      makeRequest('http://localhost:3000/api/v1/performance/records/bulk', {
        method: 'POST',
        token: TEACHER_1_TOKEN,
        body: {
          classId: CLASS_9_ID,
          subjectId: SUBJECT_MATH_ID,
          evaluationDate: '2026-12-01',
          category: 'GENERAL',
          entries: [
            { enrollmentId: enr1Id, remarks: 'Solved all algebra problems accurately.' },
            { enrollmentId: enr2Id, remarks: 'Needs extra practice on quadratic equations.' },
          ],
        },
      })
    );
    expect(bulkRes.status).toBe(201);
    const bulkJson = await bulkRes.json();
    expect(bulkJson.data.count).toBe(2);

    // Parent 1 sees Student 1's hydrated daily remarks
    const parent1Res = await listRemarksRoute(
      makeRequest(`http://localhost:3000/api/v1/performance/records?studentId=${STUDENT_1_ID}`, {
        token: PARENT_1_TOKEN,
      })
    );
    expect(parent1Res.status).toBe(200);
    const parent1Json = await parent1Res.json();
    expect(parent1Json.data.length).toBe(1);
    expect(parent1Json.data[0].remarks).toBe('Solved all algebra problems accurately.');
    expect(parent1Json.data[0].studentName).toBe('Rohan Das');
    expect(parent1Json.data[0].teacherName).toBe('Prof. Amit Roy');
    expect(parent1Json.data[0].subjectName).toBe('Mathematics');

    // Parent 2 CANNOT see Student 1's daily remarks (403 Forbidden)
    const parent2OtherRes = await listRemarksRoute(
      makeRequest(`http://localhost:3000/api/v1/performance/records?studentId=${STUDENT_1_ID}`, {
        token: PARENT_2_TOKEN,
      })
    );
    expect(parent2OtherRes.status).toBe(403);

    // Re-saving same-day remark by Teacher 1 updates existing record without creating duplicates
    const upsertRes = await bulkCreateRemarksRoute(
      makeRequest('http://localhost:3000/api/v1/performance/records/bulk', {
        method: 'POST',
        token: TEACHER_1_TOKEN,
        body: {
          classId: CLASS_9_ID,
          subjectId: SUBJECT_MATH_ID,
          evaluationDate: '2026-12-01',
          category: 'GENERAL',
          entries: [
            { enrollmentId: enr1Id, remarks: 'Updated: Solved all algebra & geometry problems.' },
          ],
        },
      })
    );
    expect(upsertRes.status).toBe(201);

    const parent1UpdatedRes = await listRemarksRoute(
      makeRequest(`http://localhost:3000/api/v1/performance/records?studentId=${STUDENT_1_ID}`, {
        token: PARENT_1_TOKEN,
      })
    );
    expect(parent1UpdatedRes.status).toBe(200);
    const parent1UpdatedJson = await parent1UpdatedRes.json();
    expect(parent1UpdatedJson.data.length).toBe(1);
    expect(parent1UpdatedJson.data[0].remarks).toBe('Updated: Solved all algebra & geometry problems.');
  });
});
