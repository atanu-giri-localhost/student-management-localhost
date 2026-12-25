import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as getSessionRoute } from '@/app/api/v1/auth/session/route';
import { POST as changeStudentPasswordRoute } from '@/app/api/v1/auth/student/change-password/route';
import { GET as getStudentLoginClassesRoute } from '@/app/api/v1/auth/student/classes/route';
import { POST as studentLoginRoute } from '@/app/api/v1/auth/student/login/route';
import { POST as createEnrollmentRoute } from '@/app/api/v1/enrollments/route';
import { GET as getNextRollRoute } from '@/app/api/v1/enrollments/next-roll/route';
import { POST as setStudentPasswordRoute } from '@/app/api/v1/students/[id]/password/route';
import { GET as getStudentDetailRoute } from '@/app/api/v1/students/[id]/route';
import { POST as issueSetupCodeRoute } from '@/app/api/v1/students/[id]/setup-code/route';
import { POST as sendSetupCodeWhatsAppRoute } from '@/app/api/v1/students/[id]/setup-code/send-whatsapp/route';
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
const TEACHER_TOKEN = 'student_pw_test_teacher_token_123456';
const ADMIN_USER_ID = '11000000-0000-4000-8000-000000000002';
const TEACHER_USER_ID = '11000000-0000-4000-8000-000000000003';
const STUDENT_AARAV_USER_ID = '11000000-0000-4000-8000-000000000005';
const STUDENT_AARAV_ID = '14000000-0000-4000-8000-000000000001';
const CLASS_10_ID = '17000000-0000-4000-8000-000000000002';
const PENDING_PARENT_ID = '13000000-0000-4000-8000-000000009901';
const VERIFIED_PARENT_ID = '13000000-0000-4000-8000-000000009902';
const RECOVERY_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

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

function extractSessionCookieToken(response) {
  const setCookie = response.headers.get('set-cookie') || '';
  const match = setCookie.match(/sms_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

async function insertSession(userId, activeRole, rawToken) {
  const id = crypto.randomUUID();
  const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();
  const now = new Date().toISOString();
  await dbIdentity
    .prepare(
      `INSERT INTO sessions (id, user_id, token_hash, active_role, ip_address, user_agent, expires_at, created_at)
       VALUES (?, ?, ?, ?, '127.0.0.1', 'vitest', ?, ?)`
    )
    .bind(id, userId, await hashSessionToken(rawToken), activeRole, futureExpiry, now)
    .run();
  return id;
}

describe('Student Class + Roll Number + Password Auth & Recovery Integration', () => {
  let aaravRoll = '';

  const loginStudent = (rollNumber, password, setupCode, classId = CLASS_10_ID) =>
    studentLoginRoute(
      makeRequest('http://localhost:3000/api/v1/auth/student/login', {
        method: 'POST',
        body: { classId, rollNumber, password, ...(setupCode !== undefined ? { setupCode } : {}) },
      })
    );

  const issueSetupCode = (studentId, body, token = ADMIN_TOKEN) =>
    issueSetupCodeRoute(
      makeRequest(`http://localhost:3000/api/v1/students/${studentId}/setup-code`, {
        method: 'POST',
        token,
        body,
      }),
      { params: Promise.resolve({ id: studentId }) }
    );

  const sendSetupCodeWhatsApp = (studentId, body, token = ADMIN_TOKEN) =>
    sendSetupCodeWhatsAppRoute(
      makeRequest(`http://localhost:3000/api/v1/students/${studentId}/setup-code/send-whatsapp`, {
        method: 'POST',
        token,
        body,
      }),
      { params: Promise.resolve({ id: studentId }) }
    );

  const setStudentPassword = (studentId, body, token = ADMIN_TOKEN) =>
    setStudentPasswordRoute(
      makeRequest(`http://localhost:3000/api/v1/students/${studentId}/password`, {
        method: 'POST',
        token,
        body,
      }),
      { params: Promise.resolve({ id: studentId }) }
    );

  const changePassword = (body, token) =>
    changeStudentPasswordRoute(
      makeRequest('http://localhost:3000/api/v1/auth/student/change-password', {
        method: 'POST',
        token,
        body,
      })
    );

  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: true });
    testEnv = {
      ...ctx.env,
      SESSION_SECRET: 'integration_test_session_secret_32chars',
      ENVIRONMENT: 'test',
      WHATSAPP_PROVIDER: 'MOCK',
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

    await insertSession(ADMIN_USER_ID, 'COACHING_ADMIN', ADMIN_TOKEN);
    await insertSession(TEACHER_USER_ID, 'TEACHER', TEACHER_TOKEN);

    const now = new Date().toISOString();
    await dbStudents.batch([
      dbStudents
        .prepare(
          `INSERT INTO parent_profiles (id, user_id, full_name, phone_normalized, email, relationship_type, created_at)
           VALUES (?, ?, 'Pending Synthetic Guardian', '+919800099901', 'pending.guardian@fixtures.example', 'Father', ?)`
        )
        .bind(PENDING_PARENT_ID, crypto.randomUUID(), now),
      dbStudents
        .prepare(
          `INSERT INTO parent_students (id, parent_profile_id, student_id, is_primary, verification_status, created_at)
           VALUES (?, ?, ?, 0, 'PENDING', ?)`
        )
        .bind(crypto.randomUUID(), PENDING_PARENT_ID, STUDENT_AARAV_ID, now),
      dbStudents
        .prepare(
          `INSERT INTO parent_profiles (id, user_id, full_name, phone_normalized, email, relationship_type, created_at)
           VALUES (?, ?, 'Verified Synthetic Guardian', '+919800099902', 'verified.guardian@fixtures.example', 'Mother', ?)`
        )
        .bind(VERIFIED_PARENT_ID, crypto.randomUUID(), now),
      dbStudents
        .prepare(
          `INSERT INTO parent_students (id, parent_profile_id, student_id, is_primary, verification_status, created_at)
           VALUES (?, ?, ?, 0, 'VERIFIED', ?)`
        )
        .bind(crypto.randomUUID(), VERIFIED_PARENT_ID, STUDENT_AARAV_ID, now),
    ]);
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

  it('issues 24h readable setup codes with RBAC, cooldown, audit, session revocation, and single-use normalized consumption', async () => {
    // Seeded Aarav row is a pre-policy account with password_hash = NULL, so DOB login stays 401 until recovery or reset
    expect((await loginStudent(aaravRoll, '14052011')).status).toBe(401);

    // Auth, RBAC, and identityVerified validation guards
    expect((await issueSetupCode(STUDENT_AARAV_ID, { identityVerified: true }, '')).status).toBe(401);
    expect((await issueSetupCode(STUDENT_AARAV_ID, { identityVerified: true }, TEACHER_TOKEN)).status).toBe(403);
    expect((await issueSetupCode(STUDENT_AARAV_ID, {})).status).toBe(400);
    expect((await issueSetupCode(STUDENT_AARAV_ID, { identityVerified: false })).status).toBe(400);

    // Seed an active STUDENT session and must_change_password = 1 to verify revocation and reset
    const preSessionId = await insertSession(
      STUDENT_AARAV_USER_ID,
      'STUDENT',
      'student_active_before_setup_code_123'
    );
    await dbIdentity
      .prepare('UPDATE users SET must_change_password = 1 WHERE id = ?')
      .bind(STUDENT_AARAV_USER_ID)
      .run();

    const issuedBeforeMs = Date.now();
    const issueRes = await issueSetupCode(STUDENT_AARAV_ID, { identityVerified: true });
    expect(issueRes.status).toBe(200);
    expect(issueRes.headers.get('cache-control')).toBe('private, no-store');

    const issueBody = await issueRes.json();
    const { setupCode, expiresAt } = issueBody.data;
    expect(setupCode).toMatch(RECOVERY_CODE_PATTERN);

    const expiresInMs = Date.parse(expiresAt) - issuedBeforeMs;
    expect(expiresInMs).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect(expiresInMs).toBeLessThanOrEqual(24 * 60 * 60 * 1000 + 60_000);

    // Verify audit_outbox recorded setupIssued: true without storing the raw code
    const auditRow = await dbIdentity
      .prepare(
        `SELECT actor_user_id, action, entity_type, entity_id, new_values
         FROM audit_outbox
         WHERE entity_type = 'USER_PASSWORD' AND entity_id = ?
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .bind(STUDENT_AARAV_USER_ID)
      .first();
    expect(auditRow).toBeTruthy();
    expect(auditRow.actor_user_id).toBe(ADMIN_USER_ID);
    expect(auditRow.action).toBe('UPDATE');
    expect(auditRow.new_values).not.toContain(setupCode);
    expect(JSON.parse(auditRow.new_values)).toMatchObject({
      setupIssued: true,
      verification: 'ADMIN_ADMISSION_RECORD',
    });

    // Verify prior active STUDENT session was revoked
    const revokedPreSession = await dbIdentity
      .prepare('SELECT revoked_at FROM sessions WHERE id = ?')
      .bind(preSessionId)
      .first();
    expect(revokedPreSession.revoked_at).toBeTruthy();

    // Verify 60s cooldown enforcement with Retry-After header
    const cooldownRes = await issueSetupCode(STUDENT_AARAV_ID, { identityVerified: true });
    expect(cooldownRes.status).toBe(429);
    const cooldownBody = await cooldownRes.json();
    expect(cooldownBody.error.code).toBe('RATE_LIMITED');
    expect(Number(cooldownRes.headers.get('retry-after'))).toBeGreaterThan(0);

    // Reject DOB and out-of-range (7-char / 16-char) passwords during recovery without consuming the code
    const dobSetupRes = await loginStudent(aaravRoll, '14052011', setupCode);
    expect(dobSetupRes.status).toBe(400);
    const dobIsoSetupRes = await loginStudent(aaravRoll, '2011-05-14', setupCode);
    expect(dobIsoSetupRes.status).toBe(400);
    const tooShortSetupRes = await loginStudent(aaravRoll, 'Abcd123', setupCode);
    expect(tooShortSetupRes.status).toBe(400);
    const tooLongSetupRes = await loginStudent(aaravRoll, 'ValidPass#123456', setupCode);
    expect(tooLongSetupRes.status).toBe(400);

    // Consume code case-insensitively without hyphen (normalized entry) using exact 8-char password
    const normalizedInput = setupCode.toLowerCase().replace('-', '');
    const setupPassword = 'Abcd1234';
    const activateRes = await loginStudent(aaravRoll, setupPassword, normalizedInput);
    expect(activateRes.status).toBe(200);
    expect(activateRes.headers.get('set-cookie')).toContain('sms_session=');
    expect(activateRes.headers.get('cache-control')).toBe('private, no-store');
    const activateBody = await activateRes.json();
    expect(activateBody.data.profiles.studentId).toBe(STUDENT_AARAV_ID);
    expect(activateBody.data.user.mustChangePassword).toBe(false);

    // Confirm DB state: password_hash set, setup hash cleared, must_change_password = 0
    const userAfterSetup = await dbIdentity
      .prepare(
        `SELECT password_hash, student_setup_hash, student_setup_expires_at, must_change_password
         FROM users WHERE id = ?`
      )
      .bind(STUDENT_AARAV_USER_ID)
      .first();
    expect(userAfterSetup.password_hash).toBeTruthy();
    expect(userAfterSetup.student_setup_hash).toBeNull();
    expect(userAfterSetup.student_setup_expires_at).toBeNull();
    expect(userAfterSetup.must_change_password).toBe(0);

    // Reject single-use replay (both lowercase hyphenated and uppercase)
    const replayLowerRes = await loginStudent(aaravRoll, 'Replay#2026', setupCode.toLowerCase());
    expect(replayLowerRes.status).toBe(401);
    const replayUpperRes = await loginStudent(aaravRoll, 'Replay#2026', setupCode);
    expect(replayUpperRes.status).toBe(401);
  });

  it('dispatches setup code via WhatsApp only to a VERIFIED guardian without logging raw codes', async () => {
    // Clear prior 60s setup-code cooldown audit row so this test exercises guardian verification + dispatch
    await dbIdentity
      .prepare(
        `DELETE FROM audit_outbox
         WHERE entity_type = 'USER_PASSWORD' AND entity_id = ? AND new_values LIKE '%"setupIssued":true%'`
      )
      .bind(STUDENT_AARAV_USER_ID)
      .run();

    // Rejects unauthenticated, non-admin, and unverified checkbox
    expect(
      (
        await sendSetupCodeWhatsApp(
          STUDENT_AARAV_ID,
          { parentProfileId: VERIFIED_PARENT_ID, identityVerified: true },
          ''
        )
      ).status
    ).toBe(401);
    expect(
      (
        await sendSetupCodeWhatsApp(
          STUDENT_AARAV_ID,
          { parentProfileId: VERIFIED_PARENT_ID, identityVerified: true },
          TEACHER_TOKEN
        )
      ).status
    ).toBe(403);
    expect(
      (
        await sendSetupCodeWhatsApp(STUDENT_AARAV_ID, {
          parentProfileId: VERIFIED_PARENT_ID,
          identityVerified: false,
        })
      ).status
    ).toBe(400);

    // Rejects PENDING (unverified) guardian
    const pendingRes = await sendSetupCodeWhatsApp(STUDENT_AARAV_ID, {
      parentProfileId: PENDING_PARENT_ID,
      identityVerified: true,
    });
    expect(pendingRes.status).toBe(403);

    const infoSpy = vi.spyOn(console, 'info');
    const warnSpy = vi.spyOn(console, 'warn');
    const errorSpy = vi.spyOn(console, 'error');
    try {
      const waRes = await sendSetupCodeWhatsApp(STUDENT_AARAV_ID, {
        parentProfileId: VERIFIED_PARENT_ID,
        identityVerified: true,
      });
      expect(waRes.status).toBe(200);
      expect(waRes.headers.get('cache-control')).toBe('private, no-store');

      const waBody = await waRes.json();
      const { setupCode, deliveryStatus, recipientPhoneMasked, expiresAt } = waBody.data;
      expect(deliveryStatus).toBe('DELIVERED');
      expect(setupCode).toMatch(RECOVERY_CODE_PATTERN);
      expect(expiresAt).toBeTruthy();
      expect(recipientPhoneMasked).toBeTruthy();
      expect(recipientPhoneMasked).not.toBe('+919800099902');
      expect(recipientPhoneMasked).toContain('*');

      const normalizedCode = setupCode.replace('-', '');
      const allLogs = [...infoSpy.mock.calls, ...warnSpy.mock.calls, ...errorSpy.mock.calls]
        .flat()
        .map((entry) => String(entry))
        .join(' ');
      expect(allLogs).not.toContain(setupCode);
      expect(allLogs).not.toContain(normalizedCode);

      const waAudit = await dbIdentity
        .prepare(
          `SELECT new_values FROM audit_outbox
           WHERE entity_type = 'USER_PASSWORD' AND entity_id = ?
           ORDER BY created_at DESC LIMIT 1`
        )
        .bind(STUDENT_AARAV_USER_ID)
        .first();
      expect(waAudit.new_values).not.toContain(setupCode);
      expect(JSON.parse(waAudit.new_values)).toMatchObject({
        setupIssued: true,
        deliveryChannel: 'WHATSAPP',
      });
    } finally {
      infoSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it('hardens admin password reset, enforces mustChangePassword gate, supports self-change, and locks out after 5 failures', async () => {
    // Auth, RBAC, and validation guards (8-15 chars, non-DOB)
    expect((await setStudentPassword(STUDENT_AARAV_ID, { resetToDob: true }, '')).status).toBe(401);
    expect((await setStudentPassword(STUDENT_AARAV_ID, { resetToDob: true }, TEACHER_TOKEN)).status).toBe(403);
    expect((await setStudentPassword(STUDENT_AARAV_ID, { password: 'short' })).status).toBe(400);
    expect((await setStudentPassword(STUDENT_AARAV_ID, { password: 'Abcd123' })).status).toBe(400);
    expect((await setStudentPassword(STUDENT_AARAV_ID, { password: 'ValidPass#123456' })).status).toBe(400);
    expect((await setStudentPassword(STUDENT_AARAV_ID, { password: '14052011' })).status).toBe(400);
    expect((await setStudentPassword(STUDENT_AARAV_ID, { password: '2011-05-14' })).status).toBe(400);

    // Seed pending setup code, lockout counters, and an active student session
    const futureLock = new Date(Date.now() + 900_000).toISOString();
    const preResetSessionId = await insertSession(
      STUDENT_AARAV_USER_ID,
      'STUDENT',
      'student_active_before_admin_reset_123'
    );
    await dbIdentity
      .prepare(
        `UPDATE users
         SET student_setup_hash = ?, student_setup_expires_at = ?, failed_login_attempts = 4, locked_until = ?
         WHERE id = ?`
      )
      .bind('a'.repeat(64), futureLock, futureLock, STUDENT_AARAV_USER_ID)
      .run();

    // 1. Custom password reset sets must_change_password = 1, clears setup/lockout, revokes session, writes audit
    const customPassword = 'CustomPass#26';
    const customRes = await setStudentPassword(STUDENT_AARAV_ID, { password: customPassword });
    expect(customRes.status).toBe(200);
    expect(customRes.headers.get('cache-control')).toBe('private, no-store');
    expect((await customRes.json()).data).toMatchObject({
      studentId: STUDENT_AARAV_ID,
      userId: STUDENT_AARAV_USER_ID,
      resetToDob: false,
      mustChangePassword: true,
    });

    const userAfterCustomReset = await dbIdentity
      .prepare(
        `SELECT password_hash, must_change_password, student_setup_hash, student_setup_expires_at,
                failed_login_attempts, locked_until
         FROM users WHERE id = ?`
      )
      .bind(STUDENT_AARAV_USER_ID)
      .first();
    expect(userAfterCustomReset.password_hash).toBeTruthy();
    expect(userAfterCustomReset.must_change_password).toBe(1);
    expect(userAfterCustomReset.student_setup_hash).toBeNull();
    expect(userAfterCustomReset.student_setup_expires_at).toBeNull();
    expect(userAfterCustomReset.failed_login_attempts).toBe(0);
    expect(userAfterCustomReset.locked_until).toBeNull();

    const revokedAfterCustom = await dbIdentity
      .prepare('SELECT revoked_at FROM sessions WHERE id = ?')
      .bind(preResetSessionId)
      .first();
    expect(revokedAfterCustom.revoked_at).toBeTruthy();

    const customAudit = await dbIdentity
      .prepare(
        `SELECT new_values FROM audit_outbox
         WHERE entity_type = 'USER_PASSWORD' AND entity_id = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .bind(STUDENT_AARAV_USER_ID)
      .first();
    expect(customAudit.new_values).not.toContain(customPassword);
    expect(JSON.parse(customAudit.new_values)).toMatchObject({
      adminReset: true,
      resetToDob: false,
      mustChangeOnNextLogin: true,
    });

    // Accept exact 8-char and exact 15-char passwords on admin custom reset
    const minAdminResetRes = await setStudentPassword(STUDENT_AARAV_ID, { password: 'Abcd1234' });
    expect(minAdminResetRes.status).toBe(200);
    expect((await minAdminResetRes.json()).data.mustChangePassword).toBe(true);

    const maxAdminResetRes = await setStudentPassword(STUDENT_AARAV_ID, { password: 'ValidPass#12345' });
    expect(maxAdminResetRes.status).toBe(200);
    expect((await maxAdminResetRes.json()).data.mustChangePassword).toBe(true);

    // 2. resetToDob also sets must_change_password = 1 and invalidates prior passwords
    const resetDobRes = await setStudentPassword(STUDENT_AARAV_ID, { resetToDob: true });
    expect(resetDobRes.status).toBe(200);
    expect((await resetDobRes.json()).data).toMatchObject({
      resetToDob: true,
      mustChangePassword: true,
    });
    expect((await loginStudent(aaravRoll, customPassword)).status).toBe(401);
    expect((await loginStudent(aaravRoll, 'ValidPass#12345')).status).toBe(401);

    const userAfterDobReset = await dbIdentity
      .prepare('SELECT must_change_password FROM users WHERE id = ?')
      .bind(STUDENT_AARAV_USER_ID)
      .first();
    expect(userAfterDobReset.must_change_password).toBe(1);

    // 3. Logging in with resetToDob returns mustChangePassword: true and gates protected routes
    const dobLoginRes = await loginStudent(aaravRoll, '14052011');
    expect(dobLoginRes.status).toBe(200);
    const dobLoginBody = await dobLoginRes.json();
    expect(dobLoginBody.data.user.mustChangePassword).toBe(true);
    const pendingStudentToken = extractSessionCookieToken(dobLoginRes);
    const pendingSessionId = dobLoginBody.data.session.id;
    expect(pendingStudentToken).toBeTruthy();

    // Regular protected route is blocked with 403 PASSWORD_CHANGE_REQUIRED
    const blockedDetailRes = await getStudentDetailRoute(
      makeRequest(`http://localhost:3000/api/v1/students/${STUDENT_AARAV_ID}`, {
        token: pendingStudentToken,
      }),
      { params: Promise.resolve({ id: STUDENT_AARAV_ID }) }
    );
    expect(blockedDetailRes.status).toBe(403);
    expect((await blockedDetailRes.json()).error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Session probe remains accessible while password change is pending
    const sessionProbeRes = await getSessionRoute(
      makeRequest('http://localhost:3000/api/v1/auth/session', { token: pendingStudentToken })
    );
    expect(sessionProbeRes.status).toBe(200);
    expect((await sessionProbeRes.json()).data.user.mustChangePassword).toBe(true);

    // Insert a second active student session to verify change-password revokes OTHER sessions only
    const otherStudentSessionId = await insertSession(
      STUDENT_AARAV_USER_ID,
      'STUDENT',
      'student_other_device_session_123'
    );

    // Reset to custom password first so we can verify server-side DOB rejection when currentPassword != DOB
    await setStudentPassword(STUDENT_AARAV_ID, { password: customPassword });
    const reLoginRes = await loginStudent(aaravRoll, customPassword);
    expect(reLoginRes.status).toBe(200);
    const currentToken = extractSessionCookieToken(reLoginRes);
    const currentSessionId = (await reLoginRes.json()).data.session.id;
    const anotherOtherSessionId = await insertSession(
      STUDENT_AARAV_USER_ID,
      'STUDENT',
      'student_second_device_session_456'
    );

    expect(
      (await changePassword({ currentPassword: customPassword, newPassword: '14052011' }, currentToken)).status
    ).toBe(400);
    expect(
      (await changePassword({ currentPassword: customPassword, newPassword: '2011-05-14' }, currentToken)).status
    ).toBe(400);
    expect(
      (await changePassword({ currentPassword: customPassword, newPassword: 'short' }, currentToken)).status
    ).toBe(400);
    expect(
      (await changePassword({ currentPassword: customPassword, newPassword: 'Abcd123' }, currentToken)).status
    ).toBe(400);
    expect(
      (await changePassword({ currentPassword: customPassword, newPassword: 'ValidPass#123456' }, currentToken)).status
    ).toBe(400);

    // Confirm DOB self-change via the initial pending session is also rejected (same-as-current check)
    expect(
      (await changePassword({ currentPassword: '14052011', newPassword: '14052011' }, pendingStudentToken)).status
    ).toBe(401);
    expect(pendingSessionId).not.toBe(otherStudentSessionId);

    // Valid self-password change with exact 8 chars clears must_change_password = 0, keeps current session alive, revokes others
    const minSelfPassword = 'Abcd1234';
    const changeMinRes = await changePassword(
      { currentPassword: customPassword, newPassword: minSelfPassword },
      currentToken
    );
    expect(changeMinRes.status).toBe(200);
    expect(changeMinRes.headers.get('cache-control')).toBe('private, no-store');
    expect((await changeMinRes.json()).data).toMatchObject({
      changed: true,
      mustChangePassword: false,
    });

    const userAfterChange = await dbIdentity
      .prepare('SELECT must_change_password FROM users WHERE id = ?')
      .bind(STUDENT_AARAV_USER_ID)
      .first();
    expect(userAfterChange.must_change_password).toBe(0);

    const currentSessionRow = await dbIdentity
      .prepare('SELECT revoked_at FROM sessions WHERE id = ?')
      .bind(currentSessionId)
      .first();
    const otherSessionRow = await dbIdentity
      .prepare('SELECT revoked_at FROM sessions WHERE id = ?')
      .bind(anotherOtherSessionId)
      .first();
    expect(currentSessionRow.revoked_at).toBeNull();
    expect(otherSessionRow.revoked_at).toBeTruthy();

    // Valid self-password change also accepts exact 15 chars
    const finalPassword = 'ValidPass#12345';
    const changeRes = await changePassword(
      { currentPassword: minSelfPassword, newPassword: finalPassword },
      currentToken
    );
    expect(changeRes.status).toBe(200);
    expect(changeRes.headers.get('cache-control')).toBe('private, no-store');
    expect((await changeRes.json()).data).toMatchObject({
      changed: true,
      mustChangePassword: false,
    });

    const changeAudit = await dbIdentity
      .prepare(
        `SELECT new_values FROM audit_outbox
         WHERE entity_type = 'USER_PASSWORD' AND entity_id = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .bind(STUDENT_AARAV_USER_ID)
      .first();
    expect(changeAudit.new_values).not.toContain(minSelfPassword);
    expect(changeAudit.new_values).not.toContain(finalPassword);
    expect(JSON.parse(changeAudit.new_values)).toMatchObject({
      selfChanged: true,
      mustChangeOnNextLogin: false,
    });

    // Current session can now access regular protected routes
    const allowedDetailRes = await getStudentDetailRoute(
      makeRequest(`http://localhost:3000/api/v1/students/${STUDENT_AARAV_ID}`, {
        token: currentToken,
      }),
      { params: Promise.resolve({ id: STUDENT_AARAV_ID }) }
    );
    expect(allowedDetailRes.status).toBe(200);

    // 4. Verify 5-attempt lockout (429) on wrong passwords still works
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await loginStudent(aaravRoll, 'WrongPassword#999')).status).toBe(401);
    }
    expect((await loginStudent(aaravRoll, finalPassword)).status).toBe(429);
  });

  it('auto-computes next serial roll number and enables immediate unlocked DOB default password login', async () => {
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

    // Unlocked DOB default policy: password_hash is initialized (PBKDF2) and must_change_password = 0
    const createdUser = await dbIdentity
      .prepare('SELECT password_hash, must_change_password FROM users WHERE id = ?')
      .bind(createdStudent.userId)
      .first();
    expect(createdUser.password_hash).toBeTruthy();
    expect(createdUser.must_change_password).toBe(0);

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

    // Immediate login with DOB succeeds with mustChangePassword: false and unlocked portal access
    const dobLoginRes = await loginStudent(nextRoll, '18092010', undefined, class11Id);
    expect(dobLoginRes.status).toBe(200);
    const dobLoginBody = await dobLoginRes.json();
    expect(dobLoginBody.data.profiles.studentId).toBe(createdStudent.id);
    expect(dobLoginBody.data.user.mustChangePassword).toBe(false);
    const riyaToken = extractSessionCookieToken(dobLoginRes);
    expect(riyaToken).toBeTruthy();

    const riyaDetailRes = await getStudentDetailRoute(
      makeRequest(`http://localhost:3000/api/v1/students/${createdStudent.id}`, {
        token: riyaToken,
      }),
      { params: Promise.resolve({ id: createdStudent.id }) }
    );
    expect(riyaDetailRes.status).toBe(200);

    // Issuing a 24h recovery code clears password_hash during the recovery window
    const riyaIssueRes = await issueSetupCode(createdStudent.id, { identityVerified: true });
    expect(riyaIssueRes.status).toBe(200);
    const { setupCode: riyaSetupCode } = (await riyaIssueRes.json()).data;
    expect(riyaSetupCode).toMatch(RECOVERY_CODE_PATTERN);

    const riyaDuringRecovery = await dbIdentity
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .bind(createdStudent.userId)
      .first();
    expect(riyaDuringRecovery.password_hash).toBeNull();
    expect((await loginStudent(nextRoll, '18092010', undefined, class11Id)).status).toBe(401);

    // Out-of-range and DOB recovery attempts fail without consuming Riya's recovery code
    expect((await loginStudent(nextRoll, 'Abcd123', riyaSetupCode, class11Id)).status).toBe(400);
    expect((await loginStudent(nextRoll, 'ValidPass#123456', riyaSetupCode, class11Id)).status).toBe(400);
    expect((await loginStudent(nextRoll, '18092010', riyaSetupCode, class11Id)).status).toBe(400);

    // Redeem recovery code with exact 15-char non-DOB password
    const riyaNewPassword = 'ValidPass#12345';
    const recoveredRes = await loginStudent(nextRoll, riyaNewPassword, riyaSetupCode, class11Id);
    expect(recoveredRes.status).toBe(200);
    const recoveredBody = await recoveredRes.json();
    expect(recoveredBody.data.profiles.studentId).toBe(createdStudent.id);
    expect(recoveredBody.data.user.mustChangePassword).toBe(false);

    // Old DOB password now fails after recovery
    expect((await loginStudent(nextRoll, '18092010', undefined, class11Id)).status).toBe(401);
  });
});
