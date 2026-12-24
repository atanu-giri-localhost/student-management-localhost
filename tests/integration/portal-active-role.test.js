import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as requestOtpRoute } from '@/app/api/v1/auth/otp/request/route';
import { POST as verifyOtpRoute } from '@/app/api/v1/auth/otp/verify/route';
import { POST as switchPortalRoute } from '@/app/api/v1/auth/session/portal/route';
import { GET as getSessionRoute } from '@/app/api/v1/auth/session/route';
import { GET as listInvoicesRoute } from '@/app/api/v1/finance/invoices/route';
import { hashOtp } from '@/lib/auth/crypto';
import { requireAuth, requireRole } from '@/lib/auth/session';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { assertCanRevokeSessions } from '@/modules/auth/auth.permissions';
import {
  requestOtpService,
  switchSessionPortalService,
  verifyOtpService,
} from '@/modules/auth/auth.service';
import {
  assertCanManageFinance,
  assertCanReadStudentFinance,
  assertCanReversePayment,
} from '@/modules/finance/finance.permissions';
import {
  assertCanReadParentProfile,
  assertIsAuthenticatedParent,
} from '@/modules/parents/parents.permissions';
import { createParentProfileService, linkParentStudentService } from '@/modules/parents/parents.service';
import {
  createExaminationService,
  getStudentExamResultsService,
} from '@/modules/performance/performance.service';
import { assertCanReadStudent } from '@/modules/students/students.permissions';
import { createEnrollmentService, createStudentService } from '@/modules/students/students.service';
import { createTeacherService } from '@/modules/teachers/teachers.service';
import { assertCanManageUsers } from '@/modules/users/users.permissions';
import { createUserService, getUserByIdService, updateUserService } from '@/modules/users/users.service';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

const TEST_SECRET = 'integration_test_session_secret_32chars';

const SEED_SUPER_ADMIN_USER_ID = '11000000-0000-4000-8000-000000000001';
const SEED_STUDENT_ONLY_USER_ID = '11000000-0000-4000-8000-000000000005';
const SEED_STUDENT_ONLY_PHONE = '+919876510001';
const SEED_STUDENT_DIYA_ID = '14000000-0000-4000-8000-000000000002';
const SEED_STUDENT_KABIR_ID = '14000000-0000-4000-8000-000000000003';
const SEED_SESSION_2026_ID = '16000000-0000-4000-8000-000000000002';
const SEED_CLASS_10_ID = '17000000-0000-4000-8000-000000000002';

const MULTI_ROLE_PHONE = '+919899900001';

let ctx;
let identityDb;
let dbStudents;
let dbAcademics;
let dbPerformance;
let testEnv;

const superAdminActor = { userId: SEED_SUPER_ADMIN_USER_ID, roles: ['SUPER_ADMIN'] };

let multiUser;
let multiStudent;
let multiTeacher;
let multiParent;
let unpublishedExam;

async function insertPendingOtpChallenge({ phoneNormalized, otp, createdAt, clientIp = '10.1.0.1' }) {
  const challengeId = crypto.randomUUID();
  const otpHash = await hashOtp(TEST_SECRET, challengeId, phoneNormalized, otp);
  const expiresAt = new Date(createdAt.getTime() + 5 * 60_000).toISOString();

  await identityDb
    .prepare(
      `INSERT INTO otp_challenges (
        id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
        delivery_status, request_ip, provider_job_id, created_at
      ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', ?, 'mock_job_portal', ?)`
    )
    .bind(challengeId, phoneNormalized, otpHash, expiresAt, clientIp, createdAt.toISOString())
    .run();

  return challengeId;
}

function makeAuthRequest(url, { method = 'GET', token = null, body } = {}) {
  const headers = new Headers();
  if (token) {
    headers.set('cookie', `sms_session=${encodeURIComponent(token)}`);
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

describe('Portal Active Role Isolation, Migration 0002, Switching, and Multi-Role Profile Linking', () => {
  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: true });
    identityDb = ctx.dbs[D1_BINDINGS.IDENTITY];
    dbStudents = ctx.dbs[D1_BINDINGS.STUDENTS];
    dbAcademics = ctx.dbs[D1_BINDINGS.ACADEMICS];
    dbPerformance = ctx.dbs[D1_BINDINGS.PERFORMANCE];

    testEnv = {
      ...ctx.env,
      SESSION_SECRET: TEST_SECRET,
      WHATSAPP_PROVIDER: 'MOCK',
      ENVIRONMENT: 'test',
      OTP_EXPIRY_MINUTES: '5',
      OTP_MAX_ATTEMPTS: '3',
      OTP_RESEND_COOLDOWN_SECONDS: '60',
    };

    const createdUser = await createUserService(
      identityDb,
      superAdminActor,
      {
        phone: MULTI_ROLE_PHONE,
        email: 'all5roles@apex.test',
        roles: ['STUDENT', 'PARENT'],
        isActive: true,
      },
      { clientIp: '10.1.0.10', requestId: 'req_multi_user_create', workerEnv: testEnv }
    );

    multiUser = await updateUserService(
      identityDb,
      superAdminActor,
      createdUser.id,
      {
        roles: ['STUDENT', 'PARENT', 'TEACHER', 'COACHING_ADMIN', 'SUPER_ADMIN'],
      },
      { clientIp: '10.1.0.10', requestId: 'req_multi_user_update', workerEnv: testEnv }
    );

    multiStudent = await createStudentService(
      dbStudents,
      testEnv,
      superAdminActor,
      {
        loginPhone: MULTI_ROLE_PHONE,
        admissionNumber: 'ADM-ALL5-001',
        fullName: 'All Five Roles User',
        dateOfBirth: '2001-05-10',
        gender: 'Other',
        emergencyContactName: 'Guardian Five',
        emergencyContactPhone: '+919899900099',
        admissionDate: '2026-04-01',
      },
      { clientIp: '10.1.0.10', requestId: 'req_multi_student_link' }
    );

    await createEnrollmentService(
      dbStudents,
      testEnv,
      superAdminActor,
      {
        studentId: multiStudent.id,
        academicSessionId: SEED_SESSION_2026_ID,
        classId: SEED_CLASS_10_ID,
        rollNumber: '10A-55',
        enrollmentStatus: 'ACTIVE',
        startDate: '2026-04-01',
      },
      { clientIp: '10.1.0.10', requestId: 'req_multi_enrollment' }
    );

    multiTeacher = await createTeacherService(
      dbAcademics,
      testEnv,
      superAdminActor,
      {
        loginPhone: MULTI_ROLE_PHONE,
        employeeCode: 'TCH-ALL5-01',
        fullName: 'All Five Roles User',
        joiningDate: '2026-04-01',
      },
      { clientIp: '10.1.0.10', requestId: 'req_multi_teacher_link' }
    );

    multiParent = await createParentProfileService(
      dbStudents,
      testEnv,
      superAdminActor,
      {
        loginPhone: MULTI_ROLE_PHONE,
        fullName: 'All Five Roles User',
        phoneNormalized: MULTI_ROLE_PHONE,
        relationshipType: 'Guardian',
      },
      { clientIp: '10.1.0.10', requestId: 'req_multi_parent_link' }
    );

    await linkParentStudentService(
      dbStudents,
      superAdminActor,
      multiParent.id,
      {
        studentId: SEED_STUDENT_DIYA_ID,
        isPrimary: true,
        verificationStatus: 'VERIFIED',
      },
      { clientIp: '10.1.0.10', requestId: 'req_multi_parent_child_link' }
    );

    unpublishedExam = await createExaminationService(
      dbPerformance,
      testEnv,
      superAdminActor,
      {
        academicSessionId: SEED_SESSION_2026_ID,
        name: 'Draft Unpublished Exam 2026',
        examType: 'UNIT_TEST',
        startDate: '2026-12-01',
        endDate: '2026-12-03',
        isPublished: false,
      },
      { clientIp: '10.1.0.10', requestId: 'req_multi_unpub_exam' }
    );
  }, 60_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    if (ctx) {
      await ctx.cleanup();
    }
  });

  it('applies migrations/identity/0002_session_active_role.sql cleanly with active_role on sessions', async () => {
    const migrationRow = await identityDb
      .prepare('SELECT name FROM d1_migrations WHERE name = ?')
      .bind('0002_session_active_role.sql')
      .first();
    expect(migrationRow?.name).toBe('0002_session_active_role.sql');

    const tableInfo = await identityDb.prepare('PRAGMA table_info(sessions)').all();
    const activeRoleCol = (tableInfo.results || []).find((col) => col.name === 'active_role');
    expect(activeRoleCol).toBeDefined();
    expect(activeRoleCol.type).toBe('TEXT');
  });

  it('links an existing multi-role user across student, teacher, and parent profiles by loginPhone without 409 conflicts', async () => {
    expect(multiUser.roles).toEqual([
      'SUPER_ADMIN',
      'COACHING_ADMIN',
      'TEACHER',
      'PARENT',
      'STUDENT',
    ]);
    expect(multiStudent.userId).toBe(multiUser.id);
    expect(multiTeacher.userId).toBe(multiUser.id);
    expect(multiParent.userId).toBe(multiUser.id);

    const hydratedUser = await getUserByIdService(identityDb, multiUser.id, testEnv);
    expect(hydratedUser.profiles).toEqual({
      studentId: multiStudent.id, studentFullName: 'All Five Roles User',
      teacherProfileId: multiTeacher.id, teacherFullName: 'All Five Roles User',
      parentProfileId: multiParent.id, parentFullName: 'All Five Roles User',
    });

    // Duplicate domain profile for the same loginPhone still fails cleanly with 409 CONFLICT
    await expect(
      createStudentService(
        dbStudents,
        testEnv,
        superAdminActor,
        {
          loginPhone: MULTI_ROLE_PHONE,
          admissionNumber: 'ADM-ALL5-DUP',
          fullName: 'Duplicate Student Link',
          dateOfBirth: '2001-05-10',
          gender: 'Other',
          emergencyContactName: 'Guardian Five',
          emergencyContactPhone: '+919899900099',
          admissionDate: '2026-04-01',
        },
        { clientIp: '10.1.0.10', requestId: 'req_dup_st' }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });

    await expect(
      createTeacherService(
        dbAcademics,
        testEnv,
        superAdminActor,
        {
          loginPhone: MULTI_ROLE_PHONE,
          employeeCode: 'TCH-ALL5-DUP',
          fullName: 'Duplicate Teacher Link',
          joiningDate: '2026-04-01',
        },
        { clientIp: '10.1.0.10', requestId: 'req_dup_tch' }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });

    await expect(
      createParentProfileService(
        dbStudents,
        testEnv,
        superAdminActor,
        {
          loginPhone: MULTI_ROLE_PHONE,
          fullName: 'Duplicate Parent Link',
          phoneNormalized: MULTI_ROLE_PHONE,
          relationshipType: 'Guardian',
        },
        { clientIp: '10.1.0.10', requestId: 'req_dup_par' }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });

    // Nonexistent loginPhone rejects with 400 VALIDATION_ERROR
    await expect(
      createStudentService(
        dbStudents,
        testEnv,
        superAdminActor,
        {
          loginPhone: '+919000099887',
          admissionNumber: 'ADM-MISSING-PHONE',
          fullName: 'Missing User',
          dateOfBirth: '2005-01-01',
          gender: 'Male',
          emergencyContactName: 'Guardian',
          emergencyContactPhone: '+919899900099',
          admissionDate: '2026-04-01',
        },
        { clientIp: '10.1.0.10', requestId: 'req_missing_st' }
      )
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
  });

  it('persists active_role=STUDENT on verifyOtpService(portal: student) and enforces Student Fee Wall, RBAC isolation, and unpublished exam hiding', async () => {
    const now = new Date(Date.now() - 600_000);
    const otp = '112233';
    await insertPendingOtpChallenge({
      phoneNormalized: MULTI_ROLE_PHONE,
      otp,
      createdAt: now,
      clientIp: '10.1.0.20',
    });

    const verified = await verifyOtpService(identityDb, testEnv, {
      phoneNormalized: MULTI_ROLE_PHONE,
      otp,
      portal: 'student',
      userAgent: 'Vitest',
      clientIp: '10.1.0.20',
      nowDate: new Date(now.getTime() + 10_000),
    });

    expect(verified.session.activeRole).toBe('STUDENT');
    expect(verified.session.roles).toEqual(['STUDENT']);
    expect(verified.session.assignedRoles).toEqual([
      'SUPER_ADMIN',
      'COACHING_ADMIN',
      'TEACHER',
      'PARENT',
      'STUDENT',
    ]);
    expect(verified.session.profiles).toEqual({
      studentId: multiStudent.id, studentFullName: 'All Five Roles User',
      teacherProfileId: null, teacherFullName: null,
      parentProfileId: null, parentFullName: null,
    });

    const sessionRow = await identityDb
      .prepare('SELECT active_role FROM sessions WHERE id = ?')
      .bind(verified.session.sessionId)
      .first();
    expect(sessionRow?.active_role).toBe('STUDENT');

    const auth = await requireAuth(
      makeAuthRequest('http://localhost:3000/api/v1/auth/session', {
        token: verified.rawSessionToken,
      }),
      { explicitEnv: testEnv }
    );
    expect(auth.ok).toBe(true);
    expect(auth.session.activeRole).toBe('STUDENT');
    expect(auth.session.roles).toEqual(['STUDENT']);
    expect(auth.session.assignedRoles).toEqual([
      'SUPER_ADMIN',
      'COACHING_ADMIN',
      'TEACHER',
      'PARENT',
      'STUDENT',
    ]);
    expect(auth.session.profiles).toEqual({
      studentId: multiStudent.id, studentFullName: 'All Five Roles User',
      teacherProfileId: null, teacherFullName: null,
      parentProfileId: null, parentFullName: null,
    });

    // Student Fee Wall and privilege isolation while activeRole === 'STUDENT'
    expect(assertCanManageFinance(auth.session, 'req_f_mgr')?.status).toBe(403);
    expect(assertCanReversePayment(auth.session, 'req_f_rev')?.status).toBe(403);
    expect(
      (await assertCanReadStudentFinance(dbStudents, auth.session, multiStudent.id, 'req_f_own'))?.status
    ).toBe(403);
    expect(
      (await assertCanReadStudentFinance(dbStudents, auth.session, SEED_STUDENT_DIYA_ID, 'req_f_child'))?.status
    ).toBe(403);
    expect(assertCanManageUsers(auth.session, 'req_u_mgr')?.status).toBe(403);
    expect(assertCanRevokeSessions(auth.session, 'req_s_rev')?.status).toBe(403);
    expect(requireRole(auth.session, ['SUPER_ADMIN'])?.status).toBe(403);
    expect(await assertCanReadStudent(auth.session, multiStudent.id, dbStudents, 'req_st_own')).toBeNull();
    expect(
      (await assertCanReadStudent(auth.session, SEED_STUDENT_DIYA_ID, dbStudents, 'req_st_other'))?.status
    ).toBe(403);

    // Unpublished exams are hidden from STUDENT even when user also holds SUPER_ADMIN & TEACHER
    const studentExamRes = await getStudentExamResultsService(dbPerformance, testEnv, auth.session, {
      studentId: multiStudent.id,
    });
    expect(studentExamRes.results.some((r) => r.examination.id === unpublishedExam.id)).toBe(false);
    expect(
      studentExamRes.results.some((r) => r.examination.id === '22000000-0000-4000-8000-000000000001')
    ).toBe(true);

    // HTTP route check: GET /api/v1/finance/invoices returns 403 when activeRole === 'STUDENT'
    const envSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);
    try {
      const invoicesRes = await listInvoicesRoute(
        makeAuthRequest(
          `http://localhost:3000/api/v1/finance/invoices?studentId=${SEED_STUDENT_DIYA_ID}`,
          { token: verified.rawSessionToken }
        )
      );
      expect(invoicesRes.status).toBe(403);
    } finally {
      envSpy.mockRestore();
    }
  });

  it('isolates teacher, parent, admin (COACHING_ADMIN), and super_admin portals strictly on verifyOtpService and requireAuth', async () => {
    const baseTime = new Date(Date.now() - 400_000);

    // 1. Teacher portal
    await insertPendingOtpChallenge({
      phoneNormalized: MULTI_ROLE_PHONE,
      otp: '223344',
      createdAt: baseTime,
      clientIp: '10.1.0.21',
    });
    const teacherVerified = await verifyOtpService(identityDb, testEnv, {
      phoneNormalized: MULTI_ROLE_PHONE,
      otp: '223344',
      portal: 'teacher',
      userAgent: 'Vitest',
      clientIp: '10.1.0.21',
      nowDate: new Date(baseTime.getTime() + 5_000),
    });
    const teacherAuth = await requireAuth(
      makeAuthRequest('http://localhost:3000/api/v1/auth/session', {
        token: teacherVerified.rawSessionToken,
      }),
      { explicitEnv: testEnv }
    );
    expect(teacherAuth.ok).toBe(true);
    expect(teacherAuth.session.activeRole).toBe('TEACHER');
    expect(teacherAuth.session.roles).toEqual(['TEACHER']);
    expect(teacherAuth.session.profiles).toEqual({
      studentId: null, studentFullName: null,
      teacherProfileId: multiTeacher.id, teacherFullName: 'All Five Roles User',
      parentProfileId: null, parentFullName: null,
    });
    expect(assertCanManageFinance(teacherAuth.session)?.status).toBe(403);
    expect(
      (await assertCanReadStudentFinance(dbStudents, teacherAuth.session, multiStudent.id))?.status
    ).toBe(403);
    expect(assertCanManageUsers(teacherAuth.session)?.status).toBe(403);
    expect(assertCanRevokeSessions(teacherAuth.session)?.status).toBe(403);
    expect(assertIsAuthenticatedParent(teacherAuth.session)?.status).toBe(403);
    expect(assertCanReadParentProfile(teacherAuth.session, multiParent.id)?.status).toBe(403);

    // 2. Parent portal
    const parentTime = new Date(baseTime.getTime() + 60_000);
    await insertPendingOtpChallenge({
      phoneNormalized: MULTI_ROLE_PHONE,
      otp: '334455',
      createdAt: parentTime,
      clientIp: '10.1.0.22',
    });
    const parentVerified = await verifyOtpService(identityDb, testEnv, {
      phoneNormalized: MULTI_ROLE_PHONE,
      otp: '334455',
      portal: 'parent',
      userAgent: 'Vitest',
      clientIp: '10.1.0.22',
      nowDate: new Date(parentTime.getTime() + 5_000),
    });
    const parentAuth = await requireAuth(
      makeAuthRequest('http://localhost:3000/api/v1/auth/session', {
        token: parentVerified.rawSessionToken,
      }),
      { explicitEnv: testEnv }
    );
    expect(parentAuth.ok).toBe(true);
    expect(parentAuth.session.activeRole).toBe('PARENT');
    expect(parentAuth.session.roles).toEqual(['PARENT']);
    expect(parentAuth.session.profiles).toEqual({
      studentId: null, studentFullName: null,
      teacherProfileId: null, teacherFullName: null,
      parentProfileId: multiParent.id, parentFullName: 'All Five Roles User',
    });
    expect(assertIsAuthenticatedParent(parentAuth.session)).toBeNull();
    expect(assertCanManageFinance(parentAuth.session)?.status).toBe(403);
    expect(assertCanManageUsers(parentAuth.session)?.status).toBe(403);
    expect(
      await assertCanReadStudentFinance(dbStudents, parentAuth.session, SEED_STUDENT_DIYA_ID)
    ).toBeNull();
    expect(
      (await assertCanReadStudentFinance(dbStudents, parentAuth.session, SEED_STUDENT_KABIR_ID))?.status
    ).toBe(403);
    const parentExamRes = await getStudentExamResultsService(
      dbPerformance,
      testEnv,
      parentAuth.session,
      { studentId: multiStudent.id }
    );
    expect(parentExamRes.results.some((r) => r.examination.id === unpublishedExam.id)).toBe(false);

    // 3. Admin portal -> strictly activates COACHING_ADMIN (not SUPER_ADMIN)
    const adminTime = new Date(baseTime.getTime() + 120_000);
    await insertPendingOtpChallenge({
      phoneNormalized: MULTI_ROLE_PHONE,
      otp: '445566',
      createdAt: adminTime,
      clientIp: '10.1.0.23',
    });
    const adminVerified = await verifyOtpService(identityDb, testEnv, {
      phoneNormalized: MULTI_ROLE_PHONE,
      otp: '445566',
      portal: 'admin',
      userAgent: 'Vitest',
      clientIp: '10.1.0.23',
      nowDate: new Date(adminTime.getTime() + 5_000),
    });
    const adminAuth = await requireAuth(
      makeAuthRequest('http://localhost:3000/api/v1/auth/session', {
        token: adminVerified.rawSessionToken,
      }),
      { explicitEnv: testEnv }
    );
    expect(adminAuth.ok).toBe(true);
    expect(adminAuth.session.activeRole).toBe('COACHING_ADMIN');
    expect(adminAuth.session.roles).toEqual(['COACHING_ADMIN']);
    expect(adminAuth.session.profiles).toEqual({
      studentId: null, studentFullName: null,
      teacherProfileId: null, teacherFullName: null,
      parentProfileId: null, parentFullName: null,
    });
    expect(assertCanManageFinance(adminAuth.session)).toBeNull();
    expect(assertCanReversePayment(adminAuth.session)?.status).toBe(403);
    expect(assertCanManageUsers(adminAuth.session)?.status).toBe(403);
    expect(assertCanRevokeSessions(adminAuth.session)?.status).toBe(403);

    // 4. Super Admin portal
    const superTime = new Date(baseTime.getTime() + 180_000);
    await insertPendingOtpChallenge({
      phoneNormalized: MULTI_ROLE_PHONE,
      otp: '556677',
      createdAt: superTime,
      clientIp: '10.1.0.24',
    });
    const superVerified = await verifyOtpService(identityDb, testEnv, {
      phoneNormalized: MULTI_ROLE_PHONE,
      otp: '556677',
      portal: 'super_admin',
      userAgent: 'Vitest',
      clientIp: '10.1.0.24',
      nowDate: new Date(superTime.getTime() + 5_000),
    });
    const superAuth = await requireAuth(
      makeAuthRequest('http://localhost:3000/api/v1/auth/session', {
        token: superVerified.rawSessionToken,
      }),
      { explicitEnv: testEnv }
    );
    expect(superAuth.ok).toBe(true);
    expect(superAuth.session.activeRole).toBe('SUPER_ADMIN');
    expect(superAuth.session.roles).toEqual(['SUPER_ADMIN']);
    expect(superAuth.session.profiles).toEqual({
      studentId: null, studentFullName: null,
      teacherProfileId: null, teacherFullName: null,
      parentProfileId: null, parentFullName: null,
    });
    expect(assertCanManageUsers(superAuth.session)).toBeNull();
    expect(assertCanRevokeSessions(superAuth.session)).toBeNull();
    expect(assertCanManageFinance(superAuth.session)).toBeNull();
    expect(assertCanReversePayment(superAuth.session)).toBeNull();

    const superExamRes = await getStudentExamResultsService(
      dbPerformance,
      testEnv,
      superAuth.session,
      { studentId: multiStudent.id }
    );
    expect(superExamRes.results.some((r) => r.examination.id === unpublishedExam.id)).toBe(true);
  });

  it('rejects unheld portal verify with 403 PORTAL_FORBIDDEN and zero sessions while keeping requestOtpService 200 anti-enumeration', async () => {
    const reqTime = new Date(Date.now() - 130_000);
    const unregisteredRes = await requestOtpService(identityDb, testEnv, {
      phoneNormalized: '+919000077777',
      clientIp: '10.1.0.30',
      nowDate: reqTime,
    });
    const studentRes = await requestOtpService(identityDb, testEnv, {
      phoneNormalized: SEED_STUDENT_ONLY_PHONE,
      clientIp: '10.1.0.31',
      nowDate: reqTime,
    });
    const multiRes = await requestOtpService(identityDb, testEnv, {
      phoneNormalized: MULTI_ROLE_PHONE,
      clientIp: '10.1.0.32',
      nowDate: reqTime,
    });

    expect(unregisteredRes).toEqual(studentRes);
    expect(studentRes).toEqual(multiRes);
    expect(studentRes.cooldownSeconds).toBe(60);

    // HTTP route anti-enumeration check as well
    const envSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);
    try {
      const httpReq = await requestOtpRoute(
        makeAuthRequest('http://localhost:3000/api/v1/auth/otp/request', {
          method: 'POST',
          body: { phone: '+919000077778' },
        })
      );
      expect(httpReq.status).toBe(200);
      const httpBody = await httpReq.json();
      expect(httpBody.data).toEqual(studentRes);
    } finally {
      envSpy.mockRestore();
    }

    const beforeCountRow = await identityDb
      .prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?')
      .bind(SEED_STUDENT_ONLY_USER_ID)
      .first();
    const initialCount = Number(beforeCountRow?.count ?? 0);

    const verifyTime = new Date(reqTime.getTime() + 120_000);
    await insertPendingOtpChallenge({
      phoneNormalized: SEED_STUDENT_ONLY_PHONE,
      otp: '667788',
      createdAt: verifyTime,
      clientIp: '10.1.0.33',
    });

    for (const forbiddenPortal of ['admin', 'super_admin', 'teacher', 'parent']) {
      await expect(
        verifyOtpService(identityDb, testEnv, {
          phoneNormalized: SEED_STUDENT_ONLY_PHONE,
          otp: '667788',
          portal: forbiddenPortal,
          userAgent: 'Vitest',
          clientIp: '10.1.0.33',
          nowDate: new Date(verifyTime.getTime() + 5_000),
        })
      ).rejects.toMatchObject({ code: 'PORTAL_FORBIDDEN', status: 403 });
    }

    const afterForbiddenRow = await identityDb
      .prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?')
      .bind(SEED_STUDENT_ONLY_USER_ID)
      .first();
    expect(Number(afterForbiddenRow?.count ?? 0)).toBe(initialCount);

    // Same valid unconsumed challenge succeeds when selecting the held 'student' portal via HTTP verify route
    const verifyEnvSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);
    try {
      const forbiddenHttp = await verifyOtpRoute(
        makeAuthRequest('http://localhost:3000/api/v1/auth/otp/verify', {
          method: 'POST',
          body: { phone: SEED_STUDENT_ONLY_PHONE, otp: '667788', portal: 'admin' },
        })
      );
      expect(forbiddenHttp.status).toBe(403);
      expect((await forbiddenHttp.json()).error.code).toBe('PORTAL_FORBIDDEN');

      const allowedHttp = await verifyOtpRoute(
        makeAuthRequest('http://localhost:3000/api/v1/auth/otp/verify', {
          method: 'POST',
          body: { phone: SEED_STUDENT_ONLY_PHONE, otp: '667788', portal: 'student' },
        })
      );
      expect(allowedHttp.status).toBe(200);
      const allowedBody = await allowedHttp.json();
      expect(allowedBody.data.activeRole).toBe('STUDENT');
      expect(allowedBody.data.roles).toEqual(['STUDENT']);
    } finally {
      verifyEnvSpy.mockRestore();
    }

    const afterAllowedRow = await identityDb
      .prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?')
      .bind(SEED_STUDENT_ONLY_USER_ID)
      .first();
    expect(Number(afterAllowedRow?.count ?? 0)).toBe(initialCount + 1);
  });

  it('switches held portals via switchSessionPortalService and POST /api/v1/auth/session/portal and rejects unheld portals with 403', async () => {
    const now = new Date(Date.now() - 5_000);

    await insertPendingOtpChallenge({
      phoneNormalized: MULTI_ROLE_PHONE,
      otp: '778899',
      createdAt: now,
      clientIp: '10.1.0.40',
    });
    const multiLogin = await verifyOtpService(identityDb, testEnv, {
      phoneNormalized: MULTI_ROLE_PHONE,
      otp: '778899',
      portal: 'student',
      userAgent: 'Vitest',
      clientIp: '10.1.0.40',
      nowDate: new Date(now.getTime() + 5_000),
    });

    const authInitial = await requireAuth(
      makeAuthRequest('http://localhost:3000/api/v1/auth/session', {
        token: multiLogin.rawSessionToken,
      }),
      { explicitEnv: testEnv }
    );
    expect(authInitial.ok).toBe(true);

    // Service-level switch: student -> teacher
    const switchedToTeacher = await switchSessionPortalService(identityDb, testEnv, {
      session: authInitial.session,
      portal: 'teacher',
    });
    expect(switchedToTeacher.activeRole).toBe('TEACHER');
    expect(switchedToTeacher.roles).toEqual(['TEACHER']);
    expect(switchedToTeacher.profiles).toEqual({
      studentId: null, studentFullName: null,
      teacherProfileId: multiTeacher.id, teacherFullName: 'All Five Roles User',
      parentProfileId: null, parentFullName: null,
    });

    const dbAfterTeacher = await identityDb
      .prepare('SELECT active_role FROM sessions WHERE id = ?')
      .bind(multiLogin.session.sessionId)
      .first();
    expect(dbAfterTeacher?.active_role).toBe('TEACHER');

    // Route-level switches across parent -> admin -> super_admin -> student
    const envSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);
    try {
      const transitions = [
        {
          portal: 'parent',
          expectedRole: 'PARENT',
          expectedProfiles: { studentId: null, studentFullName: null, teacherProfileId: null, teacherFullName: null, parentProfileId: multiParent.id, parentFullName: 'All Five Roles User' },
        },
        {
          portal: 'admin',
          expectedRole: 'COACHING_ADMIN',
          expectedProfiles: { studentId: null, studentFullName: null, teacherProfileId: null, teacherFullName: null, parentProfileId: null, parentFullName: null },
        },
        {
          portal: 'super_admin',
          expectedRole: 'SUPER_ADMIN',
          expectedProfiles: { studentId: null, studentFullName: null, teacherProfileId: null, teacherFullName: null, parentProfileId: null, parentFullName: null },
        },
        {
          portal: 'student',
          expectedRole: 'STUDENT',
          expectedProfiles: { studentId: multiStudent.id, studentFullName: 'All Five Roles User', teacherProfileId: null, teacherFullName: null, parentProfileId: null, parentFullName: null },
        },
      ];

      for (const step of transitions) {
        const switchRes = await switchPortalRoute(
          makeAuthRequest('http://localhost:3000/api/v1/auth/session/portal', {
            method: 'POST',
            token: multiLogin.rawSessionToken,
            body: { portal: step.portal },
          })
        );
        expect(switchRes.status).toBe(200);
        const switchBody = await switchRes.json();
        expect(switchBody.data.activeRole).toBe(step.expectedRole);
        expect(switchBody.data.roles).toEqual([step.expectedRole]);
        expect(switchBody.data.profiles).toEqual(step.expectedProfiles);

        const sessionRes = await getSessionRoute(
          makeAuthRequest('http://localhost:3000/api/v1/auth/session', {
            token: multiLogin.rawSessionToken,
          })
        );
        expect(sessionRes.status).toBe(200);
        const sessionBody = await sessionRes.json();
        expect(sessionBody.data.activeRole).toBe(step.expectedRole);
        expect(sessionBody.data.roles).toEqual([step.expectedRole]);
        expect(sessionBody.data.profiles).toEqual(step.expectedProfiles);
      }

      // Student-only session cannot switch to unheld portals
      await insertPendingOtpChallenge({
        phoneNormalized: SEED_STUDENT_ONLY_PHONE,
        otp: '889900',
        createdAt: new Date(now.getTime() + 60_000),
        clientIp: '10.1.0.41',
      });
      const studentOnlyLogin = await verifyOtpService(identityDb, testEnv, {
        phoneNormalized: SEED_STUDENT_ONLY_PHONE,
        otp: '889900',
        portal: 'student',
        userAgent: 'Vitest',
        clientIp: '10.1.0.41',
        nowDate: new Date(now.getTime() + 65_000),
      });

      const studentOnlyAuth = await requireAuth(
        makeAuthRequest('http://localhost:3000/api/v1/auth/session', {
          token: studentOnlyLogin.rawSessionToken,
        }),
        { explicitEnv: testEnv }
      );
      await expect(
        switchSessionPortalService(identityDb, testEnv, {
          session: studentOnlyAuth.session,
          portal: 'admin',
        })
      ).rejects.toMatchObject({ code: 'PORTAL_FORBIDDEN', status: 403 });

      const unheldSwitchRes = await switchPortalRoute(
        makeAuthRequest('http://localhost:3000/api/v1/auth/session/portal', {
          method: 'POST',
          token: studentOnlyLogin.rawSessionToken,
          body: { portal: 'super_admin' },
        })
      );
      expect(unheldSwitchRes.status).toBe(403);
      expect((await unheldSwitchRes.json()).error.code).toBe('PORTAL_FORBIDDEN');

      const studentSessionRow = await identityDb
        .prepare('SELECT active_role FROM sessions WHERE id = ?')
        .bind(studentOnlyLogin.session.sessionId)
        .first();
      expect(studentSessionRow?.active_role).toBe('STUDENT');
    } finally {
      envSpy.mockRestore();
    }
  });

  it('idempotently grants TEACHER and PARENT roles on profile creation and avoids stray grants on 409 duplicates', async () => {
    const phone = '+919899900055';
    const otherAdminPhone = '+919899900056';
    const baseTime = new Date('2026-11-28T10:00:00.000Z');

    const countUserRole = async (userId, roleName) => {
      const row = await identityDb
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM user_roles ur
           INNER JOIN roles r ON r.id = ur.role_id
           WHERE ur.user_id = ? AND r.name = ?`
        )
        .bind(userId, roleName)
        .first();
      return Number(row?.cnt ?? 0);
    };

    // multiUser already held TEACHER and PARENT before profile creation in beforeAll -> still exactly 1 row each.
    expect(await countUserRole(multiUser.id, 'TEACHER')).toBe(1);
    expect(await countUserRole(multiUser.id, 'PARENT')).toBe(1);

    const adminOnlyUser = await createUserService(
      identityDb,
      superAdminActor,
      {
        phone,
        email: 'admin-auto-roles@apex.test',
        roles: ['COACHING_ADMIN'],
        isActive: true,
      },
      { clientIp: '10.1.0.50', requestId: 'req_auto_role_user', workerEnv: testEnv }
    );
    const otherAdminUser = await createUserService(
      identityDb,
      superAdminActor,
      {
        phone: otherAdminPhone,
        email: 'other-admin-auto-roles@apex.test',
        roles: ['COACHING_ADMIN'],
        isActive: true,
      },
      { clientIp: '10.1.0.50', requestId: 'req_other_admin_user', workerEnv: testEnv }
    );
    expect(adminOnlyUser.roles).toEqual(['COACHING_ADMIN']);
    expect(otherAdminUser.roles).toEqual(['COACHING_ADMIN']);

    // Before teacher profile creation, teacher-portal OTP request is suppressed.
    await requestOtpService(identityDb, testEnv, {
      phoneNormalized: phone,
      portal: 'teacher',
      clientIp: '10.1.0.50',
      nowDate: baseTime,
    });
    const challengesBeforeTeacher = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_normalized = ?')
      .bind(phone)
      .first();
    expect(Number(challengesBeforeTeacher?.cnt ?? 0)).toBe(0);

    // 1. Creating teacher profile grants TEACHER idempotently in DB_IDENTITY.user_roles.
    const createdTeacher = await createTeacherService(
      dbAcademics,
      testEnv,
      superAdminActor,
      {
        loginPhone: phone,
        employeeCode: 'TCH-AUTO-01',
        fullName: 'Admin Turned Teacher',
        joiningDate: '2026-04-01',
      },
      { clientIp: '10.1.0.50', requestId: 'req_auto_teacher' }
    );
    const afterTeacherUser = await getUserByIdService(identityDb, adminOnlyUser.id, testEnv);
    expect(afterTeacherUser.roles).toEqual(['COACHING_ADMIN', 'TEACHER']);
    expect(await countUserRole(adminOnlyUser.id, 'TEACHER')).toBe(1);
    expect(await countUserRole(adminOnlyUser.id, 'PARENT')).toBe(0);

    // Duplicate teacher for same user (409) does not break or grant any stray role.
    await expect(
      createTeacherService(
        dbAcademics,
        testEnv,
        superAdminActor,
        {
          loginPhone: phone,
          employeeCode: 'TCH-AUTO-DUP',
          fullName: 'Duplicate Teacher User',
          joiningDate: '2026-04-01',
        },
        { clientIp: '10.1.0.50', requestId: 'req_auto_teacher_dup_user' }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
    expect((await getUserByIdService(identityDb, adminOnlyUser.id, testEnv)).roles).toEqual([
      'COACHING_ADMIN',
      'TEACHER',
    ]);
    expect(await countUserRole(adminOnlyUser.id, 'TEACHER')).toBe(1);

    // Duplicate teacher employeeCode (409) on a different COACHING_ADMIN does NOT grant TEACHER.
    await expect(
      createTeacherService(
        dbAcademics,
        testEnv,
        superAdminActor,
        {
          loginPhone: otherAdminPhone,
          employeeCode: 'TCH-AUTO-01',
          fullName: 'Conflicting Employee Code',
          joiningDate: '2026-04-01',
        },
        { clientIp: '10.1.0.50', requestId: 'req_auto_teacher_dup_code' }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
    expect((await getUserByIdService(identityDb, otherAdminUser.id, testEnv)).roles).toEqual([
      'COACHING_ADMIN',
    ]);
    expect(await countUserRole(otherAdminUser.id, 'TEACHER')).toBe(0);

    // OTP request and verify for portal: 'teacher' now succeed.
    await requestOtpService(identityDb, testEnv, {
      phoneNormalized: phone,
      portal: 'teacher',
      clientIp: '10.1.0.50',
      nowDate: new Date(baseTime.getTime() + 61_000),
    });
    const challengesAfterTeacher = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_normalized = ?')
      .bind(phone)
      .first();
    expect(Number(challengesAfterTeacher?.cnt ?? 0)).toBe(1);

    await insertPendingOtpChallenge({
      phoneNormalized: phone,
      otp: '135791',
      createdAt: new Date(baseTime.getTime() + 65_000),
      clientIp: '10.1.0.51',
    });
    const teacherLogin = await verifyOtpService(identityDb, testEnv, {
      phoneNormalized: phone,
      otp: '135791',
      portal: 'teacher',
      userAgent: 'Vitest',
      clientIp: '10.1.0.51',
      nowDate: new Date(baseTime.getTime() + 70_000),
    });
    expect(teacherLogin.session.activeRole).toBe('TEACHER');
    expect(teacherLogin.session.roles).toEqual(['TEACHER']);
    expect(teacherLogin.session.assignedRoles).toEqual(['COACHING_ADMIN', 'TEACHER']);
    expect(teacherLogin.session.profiles.teacherProfileId).toBe(createdTeacher.id);

    // Before parent profile creation, parent-portal OTP request is suppressed.
    await requestOtpService(identityDb, testEnv, {
      phoneNormalized: phone,
      portal: 'parent',
      clientIp: '10.1.0.52',
      nowDate: new Date(baseTime.getTime() + 122_000),
    });
    const challengesBeforeParent = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_normalized = ?')
      .bind(phone)
      .first();
    expect(Number(challengesBeforeParent?.cnt ?? 0)).toBe(2);

    // 2. Creating parent profile grants PARENT idempotently in DB_IDENTITY.user_roles.
    const createdParent = await createParentProfileService(
      dbStudents,
      testEnv,
      superAdminActor,
      {
        loginPhone: phone,
        fullName: 'Admin Turned Parent',
        phoneNormalized: phone,
        relationshipType: 'Guardian',
      },
      { clientIp: '10.1.0.52', requestId: 'req_auto_parent' }
    );
    const afterParentUser = await getUserByIdService(identityDb, adminOnlyUser.id, testEnv);
    expect(afterParentUser.roles).toEqual(['COACHING_ADMIN', 'TEACHER', 'PARENT']);
    expect(await countUserRole(adminOnlyUser.id, 'PARENT')).toBe(1);
    expect(await countUserRole(adminOnlyUser.id, 'TEACHER')).toBe(1);
    expect(await countUserRole(adminOnlyUser.id, 'STUDENT')).toBe(0);

    // Duplicate parent profile (409) does not break or grant any stray role.
    await expect(
      createParentProfileService(
        dbStudents,
        testEnv,
        superAdminActor,
        {
          loginPhone: phone,
          fullName: 'Duplicate Parent User',
          phoneNormalized: phone,
          relationshipType: 'Guardian',
        },
        { clientIp: '10.1.0.52', requestId: 'req_auto_parent_dup' }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
    expect((await getUserByIdService(identityDb, adminOnlyUser.id, testEnv)).roles).toEqual([
      'COACHING_ADMIN',
      'TEACHER',
      'PARENT',
    ]);
    expect(await countUserRole(adminOnlyUser.id, 'PARENT')).toBe(1);
    expect(await countUserRole(adminOnlyUser.id, 'STUDENT')).toBe(0);

    // OTP request and verify for portal: 'parent' now succeed.
    await requestOtpService(identityDb, testEnv, {
      phoneNormalized: phone,
      portal: 'parent',
      clientIp: '10.1.0.52',
      nowDate: new Date(baseTime.getTime() + 183_000),
    });
    const challengesAfterParent = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_normalized = ?')
      .bind(phone)
      .first();
    expect(Number(challengesAfterParent?.cnt ?? 0)).toBe(3);

    await insertPendingOtpChallenge({
      phoneNormalized: phone,
      otp: '246802',
      createdAt: new Date(baseTime.getTime() + 187_000),
      clientIp: '10.1.0.53',
    });
    const parentLogin = await verifyOtpService(identityDb, testEnv, {
      phoneNormalized: phone,
      otp: '246802',
      portal: 'parent',
      userAgent: 'Vitest',
      clientIp: '10.1.0.53',
      nowDate: new Date(baseTime.getTime() + 192_000),
    });
    expect(parentLogin.session.activeRole).toBe('PARENT');
    expect(parentLogin.session.roles).toEqual(['PARENT']);
    expect(parentLogin.session.assignedRoles).toEqual(['COACHING_ADMIN', 'TEACHER', 'PARENT']);
    expect(parentLogin.session.profiles.parentProfileId).toBe(createdParent.id);
  });
});
