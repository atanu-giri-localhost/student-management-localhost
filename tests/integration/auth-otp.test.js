import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hashOtp, hashSessionToken } from '@/lib/auth/crypto';
import { hydrateUserProfiles } from '@/lib/auth/profile-hydration';
import { requireAuth, getClientIp, shouldUseSecureCookie } from '@/lib/auth/session';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import {
  consumeOtpAndCreateSessionBatch,
  findActiveSessionByTokenHash,
} from '@/modules/auth/auth.repository';
import { assertCanRevokeSessions } from '@/modules/auth/auth.permissions';
import {
  logoutService,
  requestOtpService,
  revokeUserSessionsService,
  verifyOtpService,
} from '@/modules/auth/auth.service';
import { assertCanManageUsers } from '@/modules/users/users.permissions';
import {
  createUserService,
  deactivateUserService,
  getUserByIdService,
  listUsersService,
  updateUserService,
} from '@/modules/users/users.service';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

const TEST_SECRET = 'integration_test_session_secret_32chars';

let ctx;
let identityDb;
let testEnv;

describe('Phase B2 WhatsApp OTP, Session Lifecycle, Cross-D1 Hydration, Audit Outbox & Users RBAC', () => {
  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: true });
    identityDb = ctx.dbs[D1_BINDINGS.IDENTITY];
    testEnv = {
      ...ctx.env,
      SESSION_SECRET: TEST_SECRET,
      WHATSAPP_PROVIDER: 'MOCK',
      ENVIRONMENT: 'test',
      OTP_EXPIRY_MINUTES: '5',
      OTP_MAX_ATTEMPTS: '3',
      OTP_RESEND_COOLDOWN_SECONDS: '60',
    };
  }, 60000);

  afterAll(async () => {
    vi.restoreAllMocks();
    if (ctx) {
      await ctx.cleanup();
    }
  });

  it('includes provider_job_id column on DB_IDENTITY otp_challenges', async () => {
    const cols = await identityDb.prepare('PRAGMA table_info(otp_challenges)').all();
    const names = (cols.results || []).map((c) => c.name);
    expect(names).toContain('provider_job_id');
  });

  it('prevents account enumeration and never dispatches WhatsApp for unregistered phones', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const unregisteredPhone = '+919000099999';
      const resUnregistered = await requestOtpService(
        identityDb,
        { ...testEnv, WHATSAPP_PROVIDER: 'OGENSYNC', WHATSAPP_API_KEY: 'trn_live_dummy' },
        { phoneNormalized: unregisteredPhone, clientIp: '10.0.0.10' }
      );
      const resRegistered = await requestOtpService(
        identityDb,
        testEnv,
        { phoneNormalized: '+919999900001', clientIp: '10.0.0.11' }
      );

      expect(resUnregistered).toEqual(resRegistered);
      expect(resUnregistered.cooldownSeconds).toBe(60);
      expect(fetchSpy).not.toHaveBeenCalled();

      const challengeCount = await identityDb
        .prepare('SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_normalized = ?')
        .bind(unregisteredPhone)
        .first();
      expect(Number(challengeCount?.cnt ?? 0)).toBe(0);

      const expectedPhoneHash = await hashOtp(TEST_SECRET, 'otp-rl', unregisteredPhone, 'v1');
      const rateRows = await identityDb
        .prepare('SELECT phone_hash FROM otp_rate_limits WHERE phone_hash = ?')
        .bind(expectedPhoneHash)
        .all();
      expect(rateRows.results).toHaveLength(1);
      expect(rateRows.results[0].phone_hash).toMatch(/^[a-f0-9]{64}$/);
      expect(rateRows.results[0].phone_hash).not.toContain('9000099999');

      const plaintextCount = await identityDb
        .prepare('SELECT COUNT(*) AS cnt FROM otp_rate_limits WHERE phone_hash LIKE ?')
        .bind('%9000099999%')
        .first();
      expect(Number(plaintextCount?.cnt ?? 0)).toBe(0);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('dispatches via Ogensync adapter for active users and persists provider_job_id + hashed OTP', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          jobId: 'job_ogensync_demo_1',
          status: 'queued',
          statusUrl: '/v1/messages/job_ogensync_demo_1',
          replayed: false,
          chargePaise: 80,
        }),
        { status: 202 }
      )
    );

    await requestOtpService(
      identityDb,
      {
        ...testEnv,
        WHATSAPP_PROVIDER: 'OGENSYNC',
        WHATSAPP_API_KEY: 'trn_live_secret_123',
        OGENSYNC_BASE_URL: 'https://transport.ogensync.com',
      },
      { phoneNormalized: '+919999900002', clientIp: '10.0.0.12' }
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const challenge = await identityDb
      .prepare(
        'SELECT otp_hash, delivery_status, provider_job_id FROM otp_challenges WHERE phone_normalized = ? ORDER BY created_at DESC LIMIT 1'
      )
      .bind('+919999900002')
      .first();

    expect(challenge?.delivery_status).toBe('DELIVERED');
    expect(challenge?.provider_job_id).toBe('job_ogensync_demo_1');
    expect(challenge?.otp_hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('enforces 60s per-phone cooldown and 5/hour per-IP rate limits', async () => {
    const phone = '+919876500001';
    const baseTime = new Date('2026-11-25T10:00:00.000Z');

    await requestOtpService(identityDb, testEnv, {
      phoneNormalized: phone,
      clientIp: '10.0.0.50',
      nowDate: baseTime,
    });

    await expect(
      requestOtpService(identityDb, testEnv, {
        phoneNormalized: phone,
        clientIp: '10.0.0.51',
        nowDate: new Date(baseTime.getTime() + 30_000),
      })
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });

    for (let i = 0; i < 5; i++) {
      await requestOtpService(identityDb, testEnv, {
        phoneNormalized: `+91980000010${i}`,
        clientIp: '10.0.0.99',
        nowDate: new Date(baseTime.getTime() + i * 1000),
      });
    }

    await expect(
      requestOtpService(identityDb, testEnv, {
        phoneNormalized: '+919800000199',
        clientIp: '10.0.0.99',
        nowDate: new Date(baseTime.getTime() + 10_000),
      })
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });

    const ipRateLimitCount = await identityDb
      .prepare("SELECT COUNT(*) AS cnt FROM auth_rate_limits WHERE scope = 'OTP_REQUEST_IP' AND ip_address = ?")
      .bind('10.0.0.99')
      .first();
    expect(Number(ipRateLimitCount?.cnt ?? 0)).toBe(5);

    const orphanChallengeCount = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM otp_challenges WHERE request_ip = ?')
      .bind('10.0.0.99')
      .first();
    expect(Number(orphanChallengeCount?.cnt ?? 0)).toBe(0);
  });

  it('enforces OTP expiry, max 3 attempts, replay protection, cross-D1 profile hydration, and logout', async () => {
    const phone = '+919876510001'; // Aarav Sharma (STUDENT)
    const issuedAt = new Date('2026-11-25T12:00:00.000Z');
    const knownOtp = '654321';
    const challengeId = crypto.randomUUID();
    const otpHash = await hashOtp(TEST_SECRET, challengeId, phone, knownOtp);

    await identityDb
      .prepare(
        `INSERT INTO otp_challenges (
          id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
          delivery_status, request_ip, provider_job_id, created_at
        ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', '10.0.0.60', 'mock_job_1', ?)`
      )
      .bind(
        challengeId,
        phone,
        otpHash,
        new Date(issuedAt.getTime() + 5 * 60_000).toISOString(),
        issuedAt.toISOString()
      )
      .run();

    // 1. Expired OTP rejected
    await expect(
      verifyOtpService(identityDb, testEnv, {
        phoneNormalized: phone,
        otp: knownOtp,
        userAgent: 'Vitest',
        clientIp: '10.0.0.60',
        nowDate: new Date(issuedAt.getTime() + 6 * 60_000),
      })
    ).rejects.toMatchObject({ code: 'INVALID_OTP', status: 401 });

    // 2. Wrong OTP increments attempts twice, then valid OTP succeeds on 3rd try
    for (let wrong = 0; wrong < 2; wrong++) {
      await expect(
        verifyOtpService(identityDb, testEnv, {
          phoneNormalized: phone,
          otp: '000000',
          userAgent: 'Vitest',
          clientIp: '10.0.0.60',
          nowDate: new Date(issuedAt.getTime() + 60_000),
        })
      ).rejects.toMatchObject({ code: 'INVALID_OTP', status: 401 });
    }

    const verified = await verifyOtpService(identityDb, testEnv, {
      phoneNormalized: phone,
      otp: knownOtp,
      userAgent: 'Vitest',
      clientIp: '10.0.0.60',
      nowDate: new Date(issuedAt.getTime() + 90_000),
    });

    expect(verified.session.roles).toContain('STUDENT');
    expect(verified.session.profiles.studentId).toBe('14000000-0000-4000-8000-000000000001');
    expect(verified.session.profiles.parentProfileId).toBeNull();
    expect(verified.session.profiles.teacherProfileId).toBeNull();

    // 3. Replay with the same OTP fails
    await expect(
      verifyOtpService(identityDb, testEnv, {
        phoneNormalized: phone,
        otp: knownOtp,
        userAgent: 'Vitest',
        clientIp: '10.0.0.60',
        nowDate: new Date(issuedAt.getTime() + 100_000),
      })
    ).rejects.toMatchObject({ code: 'INVALID_OTP', status: 401 });

    // 4. Logout revokes active session
    await logoutService(identityDb, {
      sessionId: verified.session.sessionId,
      nowDate: new Date(issuedAt.getTime() + 120_000),
    });
    const afterLogout = await findActiveSessionByTokenHash(
      identityDb,
      await hashSessionToken(verified.rawSessionToken),
      new Date(issuedAt.getTime() + 125_000).toISOString()
    );
    expect(afterLogout).toBeNull();

    // 5. Attempt limit lockout after 3 wrong guesses
    const lockChallengeId = crypto.randomUUID();
    const lockHash = await hashOtp(TEST_SECRET, lockChallengeId, phone, '111222');
    await identityDb
      .prepare(
        `INSERT INTO otp_challenges (
          id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
          delivery_status, request_ip, provider_job_id, created_at
        ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', '10.0.0.61', 'mock_job_2', ?)`
      )
      .bind(
        lockChallengeId,
        phone,
        lockHash,
        new Date(issuedAt.getTime() + 15 * 60_000).toISOString(),
        new Date(issuedAt.getTime() + 200_000).toISOString()
      )
      .run();

    for (let i = 0; i < 3; i++) {
      await expect(
        verifyOtpService(identityDb, testEnv, {
          phoneNormalized: phone,
          otp: '999999',
          userAgent: 'Vitest',
          clientIp: '10.0.0.61',
          nowDate: new Date(issuedAt.getTime() + 210_000),
        })
      ).rejects.toMatchObject({ code: 'INVALID_OTP', status: 401 });
    }

    await expect(
      verifyOtpService(identityDb, testEnv, {
        phoneNormalized: phone,
        otp: '111222',
        userAgent: 'Vitest',
        clientIp: '10.0.0.61',
        nowDate: new Date(issuedAt.getTime() + 220_000),
      })
    ).rejects.toMatchObject({ code: 'INVALID_OTP', status: 401 });
  });

  it('hydrates TEACHER and PARENT profiles across DB_ACADEMICS and DB_STUDENTS and degrades gracefully if profile DBs are unavailable', async () => {
    const teacherProfiles = await hydrateUserProfiles(testEnv, {
      userId: '11000000-0000-4000-8000-000000000003',
      roles: ['TEACHER'],
    });
    expect(teacherProfiles).toEqual({
      parentProfileId: null,
      teacherProfileId: '1b000000-0000-4000-8000-000000000001',
      studentId: null,
      studentFullName: null,
      teacherFullName: 'Fixture Class Teacher',
      parentFullName: null,
    });

    const parentProfiles = await hydrateUserProfiles(testEnv, {
      userId: '11000000-0000-4000-8000-000000000006',
      roles: ['PARENT'],
    });
    expect(parentProfiles).toEqual({
      parentProfileId: '13000000-0000-4000-8000-000000000001',
      teacherProfileId: null,
      studentId: null,
      studentFullName: null,
      teacherFullName: null,
      parentFullName: 'Fixture Guardian',
    });

    // Degraded DB_STUDENTS / DB_ACADEMICS returns null profile IDs without breaking identity
    const degradedEnv = { ...testEnv, DB_STUDENTS: undefined, DB_ACADEMICS: undefined };
    const degradedTeacher = await hydrateUserProfiles(degradedEnv, {
      userId: '11000000-0000-4000-8000-000000000003',
      roles: ['TEACHER'],
    });
    expect(degradedTeacher).toEqual({
      parentProfileId: null,
      teacherProfileId: null,
      studentId: null,
      parentFullName: null,
      teacherFullName: null,
      studentFullName: null,
    });
  });

  it('enforces SUPER_ADMIN RBAC on users/revoke and revokes sessions on role change or deactivation', async () => {
    const superAdminSession = {
      userId: '11000000-0000-4000-8000-000000000001',
      roles: ['SUPER_ADMIN'],
    };
    const coachingAdminSession = {
      userId: '11000000-0000-4000-8000-000000000002',
      roles: ['COACHING_ADMIN'],
    };

    expect(assertCanManageUsers(superAdminSession)).toBeNull();
    expect(assertCanManageUsers(coachingAdminSession)?.status).toBe(403);
    expect(assertCanRevokeSessions({ roles: ['TEACHER'] })?.status).toBe(403);

    // Seeded teacher detail hydrates teacherProfileId across DB_ACADEMICS
    const seededTeacher = await getUserByIdService(
      identityDb,
      '11000000-0000-4000-8000-000000000003',
      testEnv
    );
    expect(seededTeacher.profiles.teacherProfileId).toBe('1b000000-0000-4000-8000-000000000001');

    // Create user + duplicate conflict check
    const created = await createUserService(
      identityDb,
      superAdminSession,
      { phone: '+919811122233', email: 'newstaff@apex.test', roles: ['TEACHER'], isActive: true },
      { clientIp: '10.0.0.70', requestId: 'req_usr_1', workerEnv: testEnv }
    );
    expect(created.phoneNormalized).toBe('+919811122233');
    expect(created.roles).toEqual(['TEACHER']);

    await expect(
      createUserService(
        identityDb,
        superAdminSession,
        { phone: '+919811122233', roles: ['TEACHER'], isActive: true },
        { clientIp: '10.0.0.70', requestId: 'req_usr_dup', workerEnv: testEnv }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });

    // Create active + expired sessions and test requireAuth
    const rawToken = 'test_raw_session_token_value_123456';
    const tokenHash = await hashSessionToken(rawToken);
    const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();
    await identityDb
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at, user_agent, ip_address, created_at)
         VALUES (?, ?, ?, ?, NULL, 'Vitest', '10.0.0.70', ?)`
      )
      .bind(crypto.randomUUID(), created.id, tokenHash, futureExpiry, new Date().toISOString())
      .run();

    const expiredRawToken = 'test_expired_session_token_value_123';
    await identityDb
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at, user_agent, ip_address, created_at)
         VALUES (?, ?, ?, ?, NULL, 'Vitest', '10.0.0.70', ?)`
      )
      .bind(
        crypto.randomUUID(),
        created.id,
        await hashSessionToken(expiredRawToken),
        '2020-01-01T00:00:00.000Z',
        new Date().toISOString()
      )
      .run();

    const expiredReq = new Request('http://localhost:3000/api/v1/auth/session', {
      headers: { cookie: `sms_session=${expiredRawToken}` },
    });
    const expiredAuth = await requireAuth(expiredReq, { explicitEnv: testEnv });
    expect(expiredAuth.ok).toBe(false);
    expect(expiredAuth.response.status).toBe(401);

    const authedReq = new Request('http://localhost:3000/api/v1/auth/session', {
      headers: { cookie: `sms_session=${rawToken}` },
    });
    const authRes = await requireAuth(authedReq, { explicitEnv: testEnv });
    expect(authRes.ok).toBe(true);
    expect(authRes.session.userId).toBe(created.id);

    // Role update atomically revokes active sessions
    const updated = await updateUserService(
      identityDb,
      superAdminSession,
      created.id,
      { roles: ['COACHING_ADMIN'] },
      { clientIp: '10.0.0.70', requestId: 'req_usr_upd', workerEnv: testEnv }
    );
    expect(updated.roles).toEqual(['COACHING_ADMIN']);

    const authAfterRoleChange = await requireAuth(authedReq, { explicitEnv: testEnv });
    expect(authAfterRoleChange.ok).toBe(false);
    expect(authAfterRoleChange.response.status).toBe(401);

    // Administrative revoke + deactivation
    await revokeUserSessionsService(identityDb, {
      actorSession: superAdminSession,
      targetUserId: created.id,
      clientIp: '10.0.0.70',
      requestId: 'req_usr_rev',
    });
    const deactivated = await deactivateUserService(identityDb, superAdminSession, created.id, {
      clientIp: '10.0.0.70',
      requestId: 'req_usr_deact',
      workerEnv: testEnv,
    });
    expect(deactivated.isActive).toBe(false);

    const listRes = await listUsersService(identityDb, { page: 1, pageSize: 25, search: '+919811122233' });
    expect(listRes.total).toBe(1);

    // Escapes SQL LIKE wildcards (% and _) cleanly
    const wildcardRes = await listUsersService(identityDb, { page: 1, pageSize: 25, search: '100%' });
    expect(wildcardRes.total).toBe(0);

    // Nonexistent user revoke returns 404
    await expect(
      revokeUserSessionsService(identityDb, {
        actorSession: superAdminSession,
        targetUserId: '00000000-0000-4000-8000-999999999999',
        clientIp: '10.0.0.70',
        requestId: 'req_rev_404',
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  it('invalidates prior unconsumed OTPs, enforces verify IP sliding rate limit, and hardens session/role guards', async () => {
    const phone = '+919876520001'; // Active seeded PARENT user (Fixture Guardian)
    const t0 = new Date('2026-11-26T08:00:00.000Z');
    const c1 = crypto.randomUUID();
    const c2 = crypto.randomUUID();

    // Seed an earlier unconsumed OTP #1 and then issue OTP #2 via requestOtpService after cooldown
    await identityDb
      .prepare(
        `INSERT INTO otp_challenges (
          id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
          delivery_status, request_ip, provider_job_id, created_at
        ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', '10.0.0.80', 'job_1', ?)`
      )
      .bind(
        c1,
        phone,
        await hashOtp(TEST_SECRET, c1, phone, '111111'),
        new Date(t0.getTime() + 10 * 60_000).toISOString(),
        t0.toISOString()
      )
      .run();

    await requestOtpService(identityDb, testEnv, {
      phoneNormalized: phone,
      clientIp: '10.0.0.81',
      nowDate: new Date(t0.getTime() + 65_000),
    });

    const oldChallenge = await identityDb
      .prepare('SELECT consumed_at FROM otp_challenges WHERE id = ?')
      .bind(c1)
      .first();
    expect(oldChallenge?.consumed_at).toBeTruthy();

    // Verify per-IP sliding rate limit on verifyOtpService
    await identityDb
      .prepare(
        `INSERT INTO otp_challenges (
          id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
          delivery_status, request_ip, provider_job_id, created_at
        ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', '10.0.0.82', 'job_2', ?)`
      )
      .bind(
        c2,
        phone,
        await hashOtp(TEST_SECRET, c2, phone, '222222'),
        new Date(t0.getTime() + 10 * 60_000).toISOString(),
        new Date(t0.getTime() + 70_000).toISOString()
      )
      .run();

    const customLimitEnv = { ...testEnv, OTP_VERIFY_MAX_PER_IP: '2', OTP_VERIFY_WINDOW_MINUTES: '15' };
    for (let i = 0; i < 2; i++) {
      await expect(
        verifyOtpService(identityDb, customLimitEnv, {
          phoneNormalized: phone,
          otp: '000000',
          userAgent: 'Vitest',
          clientIp: '10.0.0.88',
          nowDate: new Date(t0.getTime() + 75_000),
        })
      ).rejects.toMatchObject({ code: 'INVALID_OTP', status: 401 });
    }
    await expect(
      verifyOtpService(identityDb, customLimitEnv, {
        phoneNormalized: phone,
        otp: '222222',
        userAgent: 'Vitest',
        clientIp: '10.0.0.88',
        nowDate: new Date(t0.getTime() + 76_000),
      })
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });

    // Prevent SUPER_ADMIN self-demotion and removing last active SUPER_ADMIN
    const superAdminSession = { userId: '11000000-0000-4000-8000-000000000001', roles: ['SUPER_ADMIN'] };
    await expect(
      updateUserService(
        identityDb,
        superAdminSession,
        '11000000-0000-4000-8000-000000000001',
        { roles: ['COACHING_ADMIN'] },
        { clientIp: '10.0.0.70', requestId: 'req_self_demote', workerEnv: testEnv }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });

    // Unchanged roles preserves active session
    const user2Token = 'unchanged_roles_session_token_12345';
    await identityDb
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, active_role, expires_at, revoked_at, user_agent, ip_address, created_at)
         VALUES (?, ?, ?, 'COACHING_ADMIN', ?, NULL, 'Vitest', '10.0.0.70', ?)`
      )
      .bind(
        crypto.randomUUID(),
        '11000000-0000-4000-8000-000000000002',
        await hashSessionToken(user2Token),
        new Date(Date.now() + 86_400_000).toISOString(),
        new Date().toISOString()
      )
      .run();
    await updateUserService(
      identityDb,
      superAdminSession,
      '11000000-0000-4000-8000-000000000002',
      { roles: ['COACHING_ADMIN'] },
      { clientIp: '10.0.0.70', requestId: 'req_same_roles', workerEnv: testEnv }
    );
    const sameRolesAuth = await requireAuth(
      new Request('http://localhost:3000/api/v1/auth/session', {
        headers: { cookie: `sms_session=${user2Token}` },
      }),
      { explicitEnv: testEnv }
    );
    expect(sameRolesAuth.ok).toBe(true);

    // Invalid active_role fails closed with 401
    const staleRoleToken = 'stale_active_role_session_token_12345';
    await identityDb
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, active_role, expires_at, revoked_at, user_agent, ip_address, created_at)
         VALUES (?, ?, ?, 'TEACHER', ?, NULL, 'Vitest', '10.0.0.70', ?)`
      )
      .bind(
        crypto.randomUUID(),
        '11000000-0000-4000-8000-000000000002',
        await hashSessionToken(staleRoleToken),
        new Date(Date.now() + 86_400_000).toISOString(),
        new Date().toISOString()
      )
      .run();
    const staleAuth = await requireAuth(
      new Request('http://localhost:3000/api/v1/auth/session', {
        headers: { cookie: `sms_session=${staleRoleToken}` },
      }),
      { explicitEnv: testEnv }
    );
    expect(staleAuth.ok).toBe(false);
    expect(staleAuth.response.status).toBe(401);

    // getClientIp and shouldUseSecureCookie hardening
    const spoofReq = new Request('http://localhost:3000/api/v1/auth/otp/request', {
      headers: { 'x-forwarded-for': '203.0.113.5' },
    });
    expect(getClientIp(spoofReq)).toBeNull();
    expect(getClientIp(spoofReq, { TRUST_PROXY_HEADERS: 'true' })).toBe('203.0.113.5');
    expect(
      getClientIp(
        new Request('http://localhost:3000/api/v1/auth/otp/request', {
          headers: { 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': '203.0.113.5' },
        })
      )
    ).toBe('198.51.100.9');
    expect(shouldUseSecureCookie({ ENVIRONMENT: 'PRODUCTION', COOKIE_SECURE: 'false' })).toBe(true);
  });

  it('surfaces honest 503 WHATSAPP_PROVIDER_UNAVAILABLE without burning phone cooldown or prior OTPs while keeping IP limit consumed', async () => {
    const outageEnv = {
      ...testEnv,
      WHATSAPP_PROVIDER: 'OGENSYNC',
      WHATSAPP_API_KEY: 'trn_live_outage_test',
      OGENSYNC_BASE_URL: 'https://transport.ogensync.com',
    };

    // 1. Missing API key fails uniformly at config check (zero DB inserts or upstream fetches)
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      await expect(
        requestOtpService(
          identityDb,
          { ...testEnv, WHATSAPP_PROVIDER: 'OGENSYNC', WHATSAPP_API_KEY: '' },
          { phoneNormalized: '+919876500002', clientIp: '10.0.1.10' }
        )
      ).rejects.toMatchObject({ code: 'WHATSAPP_PROVIDER_UNAVAILABLE', status: 503 });
      expect(fetchSpy).not.toHaveBeenCalled();

      // Seed an active prior unconsumed OTP for +919876500002 (Teacher Two, active in fixture)
      const existingChallengeId = crypto.randomUUID();
      const priorTime = new Date('2026-11-26T12:00:00.000Z');
      await identityDb
        .prepare(
          `INSERT INTO otp_challenges (
            id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
            delivery_status, request_ip, provider_job_id, created_at
          ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', '10.0.1.11', 'job_prev', ?)`
        )
        .bind(
          existingChallengeId,
          '+919876500002',
          await hashOtp(TEST_SECRET, existingChallengeId, '+919876500002', '778899'),
          new Date(priorTime.getTime() + 10 * 60_000).toISOString(),
          priorTime.toISOString()
        )
        .run();

      // 2. Ogensync 503 WHATSAPP_NOT_READY (across retry) throws 503, deletes unsent challenge,
      // releases phone cooldown row, preserves prior OTP, and keeps auth_rate_limits IP row consumed.
      fetchSpy
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { code: 'WHATSAPP_NOT_READY', message: 'Not ready' } }), {
            status: 503,
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { code: 'WHATSAPP_NOT_READY', message: 'Still not ready' } }), {
            status: 503,
          })
        );

      await expect(
        requestOtpService(identityDb, outageEnv, {
          phoneNormalized: '+919876500002',
          clientIp: '10.0.1.12',
          nowDate: new Date(priorTime.getTime() + 70_000),
        })
      ).rejects.toMatchObject({ code: 'WHATSAPP_PROVIDER_UNAVAILABLE', status: 503 });

      const priorAfterOutage = await identityDb
        .prepare('SELECT consumed_at FROM otp_challenges WHERE id = ?')
        .bind(existingChallengeId)
        .first();
      expect(priorAfterOutage?.consumed_at).toBeNull();

      const burnedChallenges = await identityDb
        .prepare('SELECT COUNT(*) AS cnt FROM otp_challenges WHERE request_ip = ?')
        .bind('10.0.1.12')
        .first();
      expect(Number(burnedChallenges?.cnt ?? 0)).toBe(0);

      const teacherTwoPhoneHash = await hashOtp(TEST_SECRET, 'otp-rl', '+919876500002', 'v1');
      const phoneCooldownAfterOutage = await identityDb
        .prepare('SELECT COUNT(*) AS cnt FROM otp_rate_limits WHERE phone_hash = ?')
        .bind(teacherTwoPhoneHash)
        .first();
      expect(Number(phoneCooldownAfterOutage?.cnt ?? 0)).toBe(0);

      const ipRowsAfterOutage = await identityDb
        .prepare("SELECT COUNT(*) AS cnt FROM auth_rate_limits WHERE scope = 'OTP_REQUEST_IP' AND ip_address = ?")
        .bind('10.0.1.12')
        .first();
      expect(Number(ipRowsAfterOutage?.cnt ?? 0)).toBe(1);

      // 3. Recipient-level 422 failure succeeds immediately (phone cooldown was released) with generic 200.
      fetchSpy.mockReset();
      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'VALIDATION_ERROR', message: 'Invalid phone' } }), {
          status: 422,
        })
      );
      const recipientRejectRes = await requestOtpService(identityDb, outageEnv, {
        phoneNormalized: '+919876500002',
        clientIp: '10.0.1.12',
        nowDate: new Date(priorTime.getTime() + 80_000),
      });
      expect(recipientRejectRes.cooldownSeconds).toBe(60);

      // Because the 503 outage kept 1 IP row consumed + step 3 added a 2nd, 3 more requests hit the 5/hr cap.
      for (let i = 0; i < 3; i++) {
        await requestOtpService(identityDb, testEnv, {
          phoneNormalized: `+91980000120${i}`,
          clientIp: '10.0.1.12',
          nowDate: new Date(priorTime.getTime() + 90_000 + i * 1000),
        });
      }
      await expect(
        requestOtpService(identityDb, testEnv, {
          phoneNormalized: '+919800001299',
          clientIp: '10.0.1.12',
          nowDate: new Date(priorTime.getTime() + 95_000),
        })
      ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });

      // 4. TimeoutError throws 503 (never swallows as 200) and does NOT retry
      fetchSpy.mockReset();
      const timeoutErr = new Error('Timed out');
      timeoutErr.name = 'TimeoutError';
      fetchSpy.mockRejectedValue(timeoutErr);
      await expect(
        requestOtpService(identityDb, outageEnv, {
          phoneNormalized: '+919876500002',
          clientIp: '10.0.1.13',
          nowDate: new Date(priorTime.getTime() + 150_000),
        })
      ).rejects.toMatchObject({ code: 'WHATSAPP_PROVIDER_UNAVAILABLE', status: 503 });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('fails closed in verifyOtpService when session insert row count is not 1', async () => {
    const phone = '+919876500002';
    const issuedAt = new Date('2026-11-26T14:00:00.000Z');
    const cId = crypto.randomUUID();
    await identityDb
      .prepare(
        `INSERT INTO otp_challenges (
          id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
          delivery_status, request_ip, provider_job_id, created_at
        ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', '10.0.1.20', 'job_verify_guard', ?)`
      )
      .bind(
        cId,
        phone,
        await hashOtp(TEST_SECRET, cId, phone, '334455'),
        new Date(issuedAt.getTime() + 10 * 60_000).toISOString(),
        issuedAt.toISOString()
      )
      .run();

    // Delegate D1 wrapper around RPC proxy so batch() returns statement[1] with meta.changes = 0
    const batchMock = vi.fn().mockResolvedValueOnce([
      { success: true, meta: { changes: 1 } },
      { success: true, meta: { changes: 0 } },
      { success: true, meta: { changes: 0 } },
    ]);
    const wrappedIdentityDb = {
      prepare: (sql) => identityDb.prepare(sql),
      batch: batchMock,
    };

    await expect(
      verifyOtpService(wrappedIdentityDb, testEnv, {
        phoneNormalized: phone,
        otp: '334455',
        userAgent: 'Vitest',
        clientIp: '10.0.1.20',
        nowDate: new Date(issuedAt.getTime() + 10_000),
      })
    ).rejects.toMatchObject({ code: 'INVALID_OTP', status: 401 });
    expect(batchMock).toHaveBeenCalledTimes(1);
  });

  it('suppresses wrong-portal OTP requests without dispatching or invalidating an existing valid student OTP', async () => {
    const studentPhone = '+919876510001'; // Seeded student-only user
    const t0 = new Date('2026-11-27T10:00:00.000Z');
    const existingStudentChallengeId = crypto.randomUUID();

    await identityDb
      .prepare(
        `INSERT INTO otp_challenges (
          id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
          delivery_status, request_ip, provider_job_id, created_at
        ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', '10.0.2.1', 'job_student_keep', ?)`
      )
      .bind(
        existingStudentChallengeId,
        studentPhone,
        await hashOtp(TEST_SECRET, existingStudentChallengeId, studentPhone, '246810'),
        new Date(t0.getTime() + 10 * 60_000).toISOString(),
        t0.toISOString()
      )
      .run();

    const beforeCountRow = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_normalized = ?')
      .bind(studentPhone)
      .first();
    const beforeCount = Number(beforeCountRow?.cnt ?? 0);

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const res = await requestOtpService(
        identityDb,
        { ...testEnv, WHATSAPP_PROVIDER: 'OGENSYNC', WHATSAPP_API_KEY: 'trn_live_dummy' },
        {
          phoneNormalized: studentPhone,
          portal: 'admin',
          clientIp: '10.0.2.2',
          nowDate: new Date(t0.getTime() + 70_000),
        }
      );

      expect(res).toEqual({
        message: 'If the phone number is registered, an OTP has been dispatched via WhatsApp.',
        cooldownSeconds: 60,
      });
      expect(fetchSpy).not.toHaveBeenCalled();

      const afterCountRow = await identityDb
        .prepare('SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_normalized = ?')
        .bind(studentPhone)
        .first();
      expect(Number(afterCountRow?.cnt ?? 0)).toBe(beforeCount);

      const existingAfter = await identityDb
        .prepare('SELECT consumed_at FROM otp_challenges WHERE id = ?')
        .bind(existingStudentChallengeId)
        .first();
      expect(existingAfter?.consumed_at).toBeNull();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('suppresses OTP requests for deactivated and zero-role users with zero fetches or challenge rows', async () => {
    const now = new Date('2026-11-27T11:00:00.000Z');
    const nowIsoStr = now.toISOString();
    const inactiveUserId = crypto.randomUUID();
    const inactivePhone = '+919811133301';
    const zeroRoleUserId = crypto.randomUUID();
    const zeroRolePhone = '+919811133302';

    await identityDb.batch([
      identityDb
        .prepare(
          'INSERT INTO users (id, phone_normalized, email, is_active, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)'
        )
        .bind(inactiveUserId, inactivePhone, 'inactive-otp@test.local', nowIsoStr, nowIsoStr),
      identityDb
        .prepare('INSERT INTO user_roles (id, user_id, role_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(crypto.randomUUID(), inactiveUserId, '10000000-0000-4000-8000-000000000004', nowIsoStr),
      identityDb
        .prepare(
          'INSERT INTO users (id, phone_normalized, email, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'
        )
        .bind(zeroRoleUserId, zeroRolePhone, 'zerorole-otp@test.local', nowIsoStr, nowIsoStr),
    ]);

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const ogensyncEnv = { ...testEnv, WHATSAPP_PROVIDER: 'OGENSYNC', WHATSAPP_API_KEY: 'trn_live_dummy' };
      const resInactive = await requestOtpService(identityDb, ogensyncEnv, {
        phoneNormalized: inactivePhone,
        clientIp: '10.0.2.10',
        nowDate: now,
      });
      const resZeroRole = await requestOtpService(identityDb, ogensyncEnv, {
        phoneNormalized: zeroRolePhone,
        clientIp: '10.0.2.11',
        nowDate: now,
      });

      const expectedGeneric = {
        message: 'If the phone number is registered, an OTP has been dispatched via WhatsApp.',
        cooldownSeconds: 60,
      };
      expect(resInactive).toEqual(expectedGeneric);
      expect(resZeroRole).toEqual(expectedGeneric);
      expect(fetchSpy).not.toHaveBeenCalled();

      const challengeCount = await identityDb
        .prepare('SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_normalized IN (?, ?)')
        .bind(inactivePhone, zeroRolePhone)
        .first();
      expect(Number(challengeCount?.cnt ?? 0)).toBe(0);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('enforces the 5/hour per-phone OTP request cap across rotating client IPs', async () => {
    const phone = '+919811144401';
    const baseTime = new Date('2026-11-27T12:00:00.000Z');

    for (let i = 0; i < 5; i++) {
      const res = await requestOtpService(identityDb, testEnv, {
        phoneNormalized: phone,
        clientIp: `10.0.3.${i + 1}`,
        nowDate: new Date(baseTime.getTime() + i * 61_000),
      });
      expect(res.cooldownSeconds).toBe(60);
    }

    await expect(
      requestOtpService(identityDb, testEnv, {
        phoneNormalized: phone,
        clientIp: '10.0.3.6',
        nowDate: new Date(baseTime.getTime() + 5 * 61_000),
      })
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });

    const phoneHash = await hashOtp(TEST_SECRET, 'otp-rl', phone, 'v1');
    const rowCount = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM otp_rate_limits WHERE phone_hash = ?')
      .bind(phoneHash)
      .first();
    expect(Number(rowCount?.cnt ?? 0)).toBe(5);
  });

  it('enforces SQL TOCTOU guards in consumeOtpAndCreateSessionBatch on concurrent deactivation or role removal', async () => {
    const issuedAt = new Date('2026-11-27T13:00:00.000Z');
    const issuedIso = issuedAt.toISOString();
    const expiresIso = new Date(issuedAt.getTime() + 10 * 60_000).toISOString();
    const sessionExpiresIso = new Date(issuedAt.getTime() + 86_400_000).toISOString();

    // Case 1: Concurrent deactivation (is_active = 0)
    const deactivatedUserId = crypto.randomUUID();
    const deactivatedPhone = '+919811144411';
    const deactivatedChallengeId = crypto.randomUUID();
    await identityDb.batch([
      identityDb
        .prepare(
          'INSERT INTO users (id, phone_normalized, email, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'
        )
        .bind(deactivatedUserId, deactivatedPhone, 'toctou-deact@test.local', issuedIso, issuedIso),
      identityDb
        .prepare('INSERT INTO user_roles (id, user_id, role_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(crypto.randomUUID(), deactivatedUserId, '10000000-0000-4000-8000-000000000004', issuedIso),
      identityDb
        .prepare(
          `INSERT INTO otp_challenges (
            id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
            delivery_status, request_ip, provider_job_id, created_at
          ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', '10.0.4.1', 'job_toctou_1', ?)`
        )
        .bind(
          deactivatedChallengeId,
          deactivatedPhone,
          await hashOtp(TEST_SECRET, deactivatedChallengeId, deactivatedPhone, '123456'),
          expiresIso,
          issuedIso
        ),
    ]);
    await identityDb
      .prepare('UPDATE users SET is_active = 0 WHERE id = ?')
      .bind(deactivatedUserId)
      .run();

    const deactBatch = await consumeOtpAndCreateSessionBatch(identityDb, {
      challengeId: deactivatedChallengeId,
      nowIso: new Date(issuedAt.getTime() + 5000).toISOString(),
      maxAttempts: 3,
      session: {
        id: crypto.randomUUID(),
        userId: deactivatedUserId,
        tokenHash: await hashSessionToken('toctou_deact_token_value_123456'),
        activeRole: 'STUDENT',
        expiresAt: sessionExpiresIso,
        userAgent: 'Vitest',
        ipAddress: '10.0.4.1',
      },
    });
    expect(Number(deactBatch?.[0]?.meta?.changes ?? 0)).toBe(0);
    expect(Number(deactBatch?.[1]?.meta?.changes ?? 0)).toBe(0);

    const deactSessions = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE user_id = ?')
      .bind(deactivatedUserId)
      .first();
    expect(Number(deactSessions?.cnt ?? 0)).toBe(0);

    const deactChallenge = await identityDb
      .prepare('SELECT consumed_at FROM otp_challenges WHERE id = ?')
      .bind(deactivatedChallengeId)
      .first();
    expect(deactChallenge?.consumed_at).toBeNull();

    // Case 2: Concurrent role removal (both specific activeRole and omitted/null activeRole)
    const strippedUserId = crypto.randomUUID();
    const strippedPhone = '+919811144412';
    const strippedChallengeId = crypto.randomUUID();
    await identityDb.batch([
      identityDb
        .prepare(
          'INSERT INTO users (id, phone_normalized, email, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'
        )
        .bind(strippedUserId, strippedPhone, 'toctou-role@test.local', issuedIso, issuedIso),
      identityDb
        .prepare('INSERT INTO user_roles (id, user_id, role_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(crypto.randomUUID(), strippedUserId, '10000000-0000-4000-8000-000000000003', issuedIso),
      identityDb
        .prepare(
          `INSERT INTO otp_challenges (
            id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
            delivery_status, request_ip, provider_job_id, created_at
          ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', '10.0.4.2', 'job_toctou_2', ?)`
        )
        .bind(
          strippedChallengeId,
          strippedPhone,
          await hashOtp(TEST_SECRET, strippedChallengeId, strippedPhone, '654321'),
          expiresIso,
          issuedIso
        ),
    ]);
    await identityDb
      .prepare('DELETE FROM user_roles WHERE user_id = ?')
      .bind(strippedUserId)
      .run();

    for (const activeRole of ['TEACHER', null]) {
      const roleBatch = await consumeOtpAndCreateSessionBatch(identityDb, {
        challengeId: strippedChallengeId,
        nowIso: new Date(issuedAt.getTime() + 5000).toISOString(),
        maxAttempts: 3,
        session: {
          id: crypto.randomUUID(),
          userId: strippedUserId,
          tokenHash: await hashSessionToken(`toctou_role_${activeRole ?? 'null'}_token`),
          activeRole,
          expiresAt: sessionExpiresIso,
          userAgent: 'Vitest',
          ipAddress: '10.0.4.2',
        },
      });
      expect(Number(roleBatch?.[0]?.meta?.changes ?? 0)).toBe(0);
      expect(Number(roleBatch?.[1]?.meta?.changes ?? 0)).toBe(0);
    }

    const strippedSessions = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE user_id = ?')
      .bind(strippedUserId)
      .first();
    expect(Number(strippedSessions?.cnt ?? 0)).toBe(0);

    const strippedChallenge = await identityDb
      .prepare('SELECT consumed_at FROM otp_challenges WHERE id = ?')
      .bind(strippedChallengeId)
      .first();
    expect(strippedChallenge?.consumed_at).toBeNull();
  });

  it('rejects zero-role user in verifyOtpService with 403 PORTAL_FORBIDDEN even when portal is omitted', async () => {
    const issuedAt = new Date('2026-11-27T14:00:00.000Z');
    const issuedIso = issuedAt.toISOString();
    const zeroRoleUserId = crypto.randomUUID();
    const zeroRolePhone = '+919811155501';
    const challengeId = crypto.randomUUID();

    await identityDb.batch([
      identityDb
        .prepare(
          'INSERT INTO users (id, phone_normalized, email, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'
        )
        .bind(zeroRoleUserId, zeroRolePhone, 'verify-zerorole@test.local', issuedIso, issuedIso),
      identityDb
        .prepare(
          `INSERT INTO otp_challenges (
            id, phone_normalized, otp_hash, expires_at, attempts, consumed_at,
            delivery_status, request_ip, provider_job_id, created_at
          ) VALUES (?, ?, ?, ?, 0, NULL, 'DELIVERED', '10.0.5.1', 'job_zero_role', ?)`
        )
        .bind(
          challengeId,
          zeroRolePhone,
          await hashOtp(TEST_SECRET, challengeId, zeroRolePhone, '445566'),
          new Date(issuedAt.getTime() + 10 * 60_000).toISOString(),
          issuedIso
        ),
    ]);

    await expect(
      verifyOtpService(identityDb, testEnv, {
        phoneNormalized: zeroRolePhone,
        otp: '445566',
        userAgent: 'Vitest',
        clientIp: '10.0.5.1',
        nowDate: new Date(issuedAt.getTime() + 10_000),
      })
    ).rejects.toMatchObject({ code: 'PORTAL_FORBIDDEN', status: 403 });

    const sessionsCount = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE user_id = ?')
      .bind(zeroRoleUserId)
      .first();
    expect(Number(sessionsCount?.cnt ?? 0)).toBe(0);

    const challengeAfter = await identityDb
      .prepare('SELECT consumed_at FROM otp_challenges WHERE id = ?')
      .bind(challengeId)
      .first();
    expect(challengeAfter?.consumed_at).toBeNull();
  });

  it('does not burn auth_rate_limits (OTP_REQUEST_IP) when a request is rejected by per-phone cooldown', async () => {
    const phone = '+919811166601';
    const clientIp = '10.0.2.77';
    const baseTime = new Date('2026-11-27T15:00:00.000Z');

    // 1. First request (suppressed unregistered phone) consumes 1 IP row and 1 phone cooldown row.
    const firstRes = await requestOtpService(identityDb, testEnv, {
      phoneNormalized: phone,
      clientIp,
      nowDate: baseTime,
    });
    expect(firstRes.cooldownSeconds).toBe(60);

    // 2. Immediate retries on the same phone within 60s return 429 RATE_LIMITED without burning IP quota.
    for (let retry = 1; retry <= 2; retry++) {
      await expect(
        requestOtpService(identityDb, testEnv, {
          phoneNormalized: phone,
          clientIp,
          nowDate: new Date(baseTime.getTime() + retry * 5_000),
        })
      ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
    }

    const ipCountAfterRetries = await identityDb
      .prepare("SELECT COUNT(*) AS cnt FROM auth_rate_limits WHERE scope = 'OTP_REQUEST_IP' AND ip_address = ?")
      .bind(clientIp)
      .first();
    expect(Number(ipCountAfterRetries?.cnt ?? 0)).toBe(1);

    const phoneHash = await hashOtp(TEST_SECRET, 'otp-rl', phone, 'v1');
    const phoneCountAfterRetries = await identityDb
      .prepare('SELECT COUNT(*) AS cnt FROM otp_rate_limits WHERE phone_hash = ?')
      .bind(phoneHash)
      .first();
    expect(Number(phoneCountAfterRetries?.cnt ?? 0)).toBe(1);

    // 3. The remaining 4/hour IP quota still works for other distinct phones, and the 6th hits 429.
    for (let i = 2; i <= 5; i++) {
      await requestOtpService(identityDb, testEnv, {
        phoneNormalized: `+91981116660${i}`,
        clientIp,
        nowDate: new Date(baseTime.getTime() + 15_000 + i * 1_000),
      });
    }
    const ipCountAtCap = await identityDb
      .prepare("SELECT COUNT(*) AS cnt FROM auth_rate_limits WHERE scope = 'OTP_REQUEST_IP' AND ip_address = ?")
      .bind(clientIp)
      .first();
    expect(Number(ipCountAtCap?.cnt ?? 0)).toBe(5);

    await expect(
      requestOtpService(identityDb, testEnv, {
        phoneNormalized: '+919811166609',
        clientIp,
        nowDate: new Date(baseTime.getTime() + 25_000),
      })
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
  });
});
