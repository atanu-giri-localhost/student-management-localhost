import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as getStudentLoginClassesRoute } from '@/app/api/v1/auth/student/classes/route';
import { POST as studentLoginRoute } from '@/app/api/v1/auth/student/login/route';
import { POST as createEnrollmentRoute } from '@/app/api/v1/enrollments/route';
import { GET as getNextRollRoute } from '@/app/api/v1/enrollments/next-roll/route';
import { POST as issueStudentSetupRoute } from '@/app/api/v1/students/[id]/password/route';
import { POST as createStudentRoute } from '@/app/api/v1/students/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let dbStudents;
let workerEnvSpy;

const ADMIN_TOKEN = 'student_pw_test_admin_token_123456';
const STUDENT_AARAV_ID = '14000000-0000-4000-8000-000000000001';
const CLASS_10_ID = '17000000-0000-4000-8000-000000000002';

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

describe('Student Class + Roll Number + Password Auth Integration', () => {
  let aaravRoll = '';

  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: true });
    testEnv = {
      ...ctx.env,
      SESSION_SECRET: 'integration_test_session_secret_32chars',
      ENVIRONMENT: 'test',
    };
    dbIdentity = ctx.dbs[D1_BINDINGS.IDENTITY];
    dbStudents = ctx.dbs[D1_BINDINGS.STUDENTS];
    workerEnvSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);

    const enrollment = await dbStudents
      .prepare(
        `SELECT roll_number FROM enrollments
         WHERE student_id = ? AND class_id = ? AND enrollment_status = 'ACTIVE'
         LIMIT 1`
      )
      .bind(STUDENT_AARAV_ID, CLASS_10_ID)
      .first();
    aaravRoll = enrollment?.roll_number || '';

    const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();
    const now = new Date().toISOString();
    await dbIdentity
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, active_role, ip_address, user_agent, expires_at, created_at)
         VALUES (?, ?, ?, 'COACHING_ADMIN', '127.0.0.1', 'vitest', ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        '11000000-0000-4000-8000-000000000002',
        await hashSessionToken(ADMIN_TOKEN),
        futureExpiry,
        now
      )
      .run();
  }, 60_000);

  afterAll(async () => {
    workerEnvSpy?.mockRestore();
    if (ctx) {
      await ctx.cleanup();
    }
  }, 30_000);

  it('lists public class options for student login without authentication', async () => {
    const res = await getStudentLoginClassesRoute(
      makeRequest('http://localhost:3000/api/v1/auth/student/classes')
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.length).toBeGreaterThanOrEqual(1);
    expect(body.data[0]).toHaveProperty('id');
    expect(body.data[0]).toHaveProperty('name');
  });

  it('requires verified setup, consumes a code only once, and revokes student sessions on recovery', async () => {
    const login = (password, setupCode) => studentLoginRoute(
      makeRequest('http://localhost:3000/api/v1/auth/student/login', {
        method: 'POST',
        body: { classId: CLASS_10_ID, rollNumber: aaravRoll, password, setupCode },
      })
    );
    const issue = (identityVerified, token = ADMIN_TOKEN) => issueStudentSetupRoute(
      makeRequest(`http://localhost:3000/api/v1/students/${STUDENT_AARAV_ID}/password`, {
        method: 'POST', token, body: { identityVerified },
      }),
      { params: Promise.resolve({ id: STUDENT_AARAV_ID }) }
    );
    const userId = '11000000-0000-4000-8000-000000000005';

    expect((await login('14052011')).status).toBe(401);
    expect((await issue(false)).status).toBe(400);
    expect((await issue(true, '')).status).toBe(401);

    const issued = await issue(true);
    expect(issued.status).toBe(200);
    expect(issued.headers.get('cache-control')).toContain('no-store');
    const { setupCode } = (await issued.json()).data;
    const stored = await dbIdentity.prepare(
      'SELECT password_hash, student_setup_hash FROM users WHERE id = ?'
    ).bind(userId).first();
    expect(stored.password_hash).toBeNull();
    expect(stored.student_setup_hash).toBe(await hashSessionToken(setupCode));

    const password = 'StudentFixturePass#2026';
    const attempts = await Promise.all([login(password, setupCode), login(password, setupCode)]);
    expect(attempts.map((response) => response.status).sort()).toEqual([200, 401]);
    const activated = attempts.find((response) => response.ok);
    expect(activated.headers.get('set-cookie')).toContain('sms_session=');
    expect((await activated.json()).data.profiles.studentId).toBe(STUDENT_AARAV_ID);
    expect((await login(password)).status).toBe(200);

    const recovery = await issue(true);
    expect(recovery.status).toBe(200);
    const sessionCount = await dbIdentity.prepare(
      "SELECT COUNT(*) AS total FROM sessions WHERE user_id = ? AND active_role = 'STUDENT' AND revoked_at IS NULL"
    ).bind(userId).first();
    expect(sessionCount.total).toBe(0);
    expect((await login(password)).status).toBe(401);

    const { setupCode: expiredCode } = (await recovery.json()).data;
    await dbIdentity.prepare('UPDATE users SET student_setup_expires_at = ? WHERE id = ?')
      .bind('2000-01-01T00:00:00.000Z', userId).run();
    expect((await login(password, expiredCode)).status).toBe(401);

    const reissued = await issue(true);
    const { setupCode: recoveryCode } = (await reissued.json()).data;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await login(password, 'x'.repeat(43))).status).toBe(401);
    }
    expect((await login(password, recoveryCode)).status).toBe(429);
    const { setupCode: unlockedCode } = (await (await issue(true)).json()).data;
    expect((await login('NewStudentFixturePassword!', unlockedCode)).status).toBe(200);
  });

  it('auto-computes next serial roll number and provisions a student account that requires setup', async () => {
    const activeSessionId = '16000000-0000-4000-8000-000000000002';
    const class11Id = '17000000-0000-4000-8000-000000000003';

    const nextRollRes = await getNextRollRoute(
      makeRequest(
        `http://localhost:3000/api/v1/enrollments/next-roll?academicSessionId=${activeSessionId}&classId=${class11Id}`,
        { token: ADMIN_TOKEN }
      )
    );
    expect(nextRollRes.status).toBe(200);
    const nextRoll = (await nextRollRes.json()).data.nextRollNumber;
    expect(nextRoll).toBe('1');

    const createStuRes = await createStudentRoute(
      makeRequest('http://localhost:3000/api/v1/students', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          autoCreateLogin: true,
          admissionNumber: 'ADM-2026-AUTO-99',
          fullName: 'Riya Verma',
          dateOfBirth: '2010-09-18',
          gender: 'Female',
          emergencyContactName: 'Raj Verma',
          emergencyContactPhone: '+919800011223',
          admissionDate: '2026-04-05',
          lifecycleStatus: 'ACTIVE',
        },
      })
    );
    expect(createStuRes.status).toBe(201);
    const createdStudent = (await createStuRes.json()).data;
    expect(createdStudent.userId).toBeTruthy();

    const enrollRes = await createEnrollmentRoute(
      makeRequest('http://localhost:3000/api/v1/enrollments', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          studentId: createdStudent.id,
          academicSessionId: activeSessionId,
          classId: class11Id,
          rollNumber: nextRoll,
          enrollmentStatus: 'ACTIVE',
          startDate: '2026-04-05',
        },
      })
    );
    expect(enrollRes.status).toBe(201);

    // Next roll should now increment to '2'
    const nextRoll2Res = await getNextRollRoute(
      makeRequest(
        `http://localhost:3000/api/v1/enrollments/next-roll?academicSessionId=${activeSessionId}&classId=${class11Id}`,
        { token: ADMIN_TOKEN }
      )
    );
    expect((await nextRoll2Res.json()).data.nextRollNumber).toBe('2');

    const loginRes = await studentLoginRoute(
      makeRequest('http://localhost:3000/api/v1/auth/student/login', {
        method: 'POST',
        body: {
          classId: class11Id,
          rollNumber: '1',
          password: '18092010',
        },
      })
    );
    expect(loginRes.status).toBe(401);
    const setupRes = await issueStudentSetupRoute(
      makeRequest(`http://localhost:3000/api/v1/students/${createdStudent.id}/password`, {
        method: 'POST', token: ADMIN_TOKEN, body: { identityVerified: true },
      }),
      { params: Promise.resolve({ id: createdStudent.id }) }
    );
    expect(setupRes.status).toBe(200);
    const { setupCode } = (await setupRes.json()).data;
    const activated = await studentLoginRoute(
      makeRequest('http://localhost:3000/api/v1/auth/student/login', {
        method: 'POST',
        body: { classId: class11Id, rollNumber: nextRoll, password: 'NewRegistrationFixture!', setupCode },
      })
    );
    expect(activated.status).toBe(200);
    expect((await activated.json()).data.profiles.studentId).toBe(createdStudent.id);
  });
});
