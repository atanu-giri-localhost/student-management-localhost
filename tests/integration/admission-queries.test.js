import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DELETE as deleteAdmissionQueryRoute,
  PATCH as patchAdmissionQueryRoute,
} from '@/app/api/v1/admission-queries/[id]/route';
import { GET as listAdmissionQueriesRoute } from '@/app/api/v1/admission-queries/route';
import { POST as requestAdmissionQueryOtpRoute } from '@/app/api/v1/public/admission-queries/otp/request/route';
import { POST as submitPublicAdmissionQueryRoute } from '@/app/api/v1/public/admission-queries/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import * as whatsappProvider from '@/lib/whatsapp/provider';
import { hashRateLimitKey } from '@/modules/admission-queries/admission-queries.service';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let dbStudents;
let workerEnvSpy;
let providerSpy;
let sendOtpMock;
let capturedOtps;
let jobCounter = 0;

const SESSION_SECRET = 'integration_test_admission_secret_32chars';

const SUPER_ADMIN_TOKEN = 'adm_q_super_admin_token_123456';
const ADMIN_TOKEN = 'adm_q_coaching_admin_token_123456';
const TEACHER_TOKEN = 'adm_q_teacher_token_123456';
const PARENT_TOKEN = 'adm_q_parent_token_123456';
const STUDENT_TOKEN = 'adm_q_student_token_123456';

function makeJsonRequest(
  url,
  { method = 'GET', token, body, origin = 'http://localhost:3000', ip } = {}
) {
  const headers = new Headers();
  if (token) headers.set('cookie', `sms_session=${token}`);
  if (method !== 'GET' && method !== 'HEAD' && origin !== null) {
    headers.set('origin', origin);
  }
  if (ip) headers.set('cf-connecting-ip', ip);
  if (body !== undefined) headers.set('content-type', 'application/json');

  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function makeEnquiryPayload(overrides = {}) {
  return {
    parentName: 'Sunita Verma',
    studentName: 'Kabir Verma',
    targetClass: 'Class IX',
    programType: 'COACHING_AND_MESS',
    phone: '9876543210',
    message: 'Interested in admission for next session.',
    ...overrides,
  };
}

function makeOtpRequest(body, { ip, origin = 'http://localhost:3000' } = {}) {
  return requestAdmissionQueryOtpRoute(
    makeJsonRequest('http://localhost:3000/api/v1/public/admission-queries/otp/request', {
      method: 'POST',
      ip,
      origin,
      body,
    })
  );
}

function makeSubmitRequest(body, { ip, origin = 'http://localhost:3000' } = {}) {
  return submitPublicAdmissionQueryRoute(
    makeJsonRequest('http://localhost:3000/api/v1/public/admission-queries', {
      method: 'POST',
      ip,
      origin,
      body,
    })
  );
}

function makeDefaultSendOtpImpl() {
  return async (params) => {
    jobCounter += 1;
    capturedOtps.set(params.challengeId, {
      otpCode: params.otpCode,
      phoneNormalized: params.phoneNormalized,
      purpose: params.purpose,
      keyPrefix: params.keyPrefix,
      expiryMinutes: params.expiryMinutes,
    });
    return {
      ok: true,
      providerJobId: `job_adm_test_${jobCounter}`,
      status: 'queued',
      replayed: false,
    };
  };
}

async function requestOtpAndCapture(phone, ip) {
  const res = await makeOtpRequest({ phone }, { ip });
  const json = await res.json();
  const challengeId = json?.data?.challengeId ?? null;
  const captured = challengeId ? (capturedOtps.get(challengeId) ?? null) : null;
  return { res, json, challengeId, otp: captured?.otpCode ?? null, captured };
}

async function agePhoneOtpRateLimits(phoneNormalized, secondsAgo) {
  const otpPhoneHash = await hashRateLimitKey(SESSION_SECRET, 'adm-otp-phone:', phoneNormalized);
  const olderIso = new Date(Date.now() - secondsAgo * 1000).toISOString();
  await dbStudents
    .prepare(
      `UPDATE admission_query_rate_limits
       SET created_at = ?
       WHERE bucket_type = 'PHONE' AND key_hash = ?`
    )
    .bind(olderIso, otpPhoneHash)
    .run();
}

function wrongOtpDifferentFrom(otp) {
  return otp === '000000' ? '111111' : '000000';
}

describe('Admission Queries Integration Tests (DB_STUDENTS)', () => {
  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: false });
    testEnv = {
      ...ctx.env,
      SESSION_SECRET,
      ENVIRONMENT: 'test',
      NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
    };
    dbIdentity = ctx.dbs[D1_BINDINGS.IDENTITY];
    dbStudents = ctx.dbs[D1_BINDINGS.STUDENTS];
    capturedOtps = new Map();
    sendOtpMock = vi.fn(makeDefaultSendOtpImpl());

    workerEnvSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);
    providerSpy = vi.spyOn(whatsappProvider, 'createWhatsAppProvider').mockReturnValue({
      name: 'OGENSYNC',
      sendOtp: sendOtpMock,
    });

    await dbStudents.prepare('PRAGMA foreign_keys = ON').run();
    const fkCheck = await dbStudents.prepare('PRAGMA foreign_keys').first();
    expect(Number(fkCheck?.foreign_keys ?? 0)).toBe(1);

    const now = new Date().toISOString();
    const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();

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

    const users = [
      ['11000000-0000-4000-8000-000000000011', '+919900000011', '10000000-0000-4000-8000-000000000001', SUPER_ADMIN_TOKEN, 'SUPER_ADMIN'],
      ['11000000-0000-4000-8000-000000000012', '+919900000012', '10000000-0000-4000-8000-000000000002', ADMIN_TOKEN, 'COACHING_ADMIN'],
      ['11000000-0000-4000-8000-000000000013', '+919900000013', '10000000-0000-4000-8000-000000000003', TEACHER_TOKEN, 'TEACHER'],
      ['11000000-0000-4000-8000-000000000014', '+919900000014', '10000000-0000-4000-8000-000000000004', STUDENT_TOKEN, 'STUDENT'],
      ['11000000-0000-4000-8000-000000000015', '+919900000015', '10000000-0000-4000-8000-000000000005', PARENT_TOKEN, 'PARENT'],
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
  }, 120_000);

  beforeEach(() => {
    sendOtpMock.mockReset();
    sendOtpMock.mockImplementation(makeDefaultSendOtpImpl());
    providerSpy.mockClear();
  });

  afterAll(async () => {
    providerSpy?.mockRestore();
    workerEnvSpy?.mockRestore();
    await ctx?.cleanup?.();
  });

  it('completes OTP request -> verify -> 201 receipt with hashed OTP/phone/IP and zero audit_outbox rows', async () => {
    const rawIp = '203.0.113.10';
    const rawPhone = '98765 43210';

    const issued = await requestOtpAndCapture(rawPhone, rawIp);
    expect(issued.res.status).toBe(200);
    expect(issued.json.data).toMatchObject({
      challengeId: expect.any(String),
      cooldownSeconds: 60,
      expiresInSeconds: 300,
      maxAttempts: 5,
    });
    expect(issued.otp).toMatch(/^\d{6}$/);
    expect(issued.captured).toMatchObject({
      phoneNormalized: '+919876543210',
      purpose: 'admission_enquiry',
      keyPrefix: 'sms-enq-otp-',
      expiryMinutes: 5,
    });

    const challengeRow = await dbStudents
      .prepare('SELECT * FROM admission_query_otp_challenges WHERE id = ?')
      .bind(issued.challengeId)
      .first();
    expect(challengeRow).toBeTruthy();
    expect(challengeRow.delivery_status).toBe('DELIVERED');
    expect(challengeRow.phone_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(challengeRow.otp_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(challengeRow.request_ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(challengeRow.phone_hash).not.toContain('9876543210');
    expect(challengeRow.otp_hash).not.toContain(issued.otp);
    expect(challengeRow.request_ip_hash).not.toBe(rawIp);
    expect(JSON.stringify(challengeRow)).not.toContain('9876543210');
    expect(JSON.stringify(challengeRow)).not.toContain(issued.otp);

    const submitRes = await makeSubmitRequest(
      makeEnquiryPayload({
        phone: rawPhone,
        challengeId: issued.challengeId,
        otp: issued.otp,
      }),
      { ip: rawIp }
    );
    expect(submitRes.status).toBe(201);
    const json = await submitRes.json();
    expect(Object.keys(json.data).sort()).toEqual(['receivedAt', 'referenceCode', 'status']);
    expect(json.data.status).toBe('NEW');
    expect(json.data.referenceCode).toMatch(/^ENQ-\d{8}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);

    const saved = await dbStudents
      .prepare('SELECT * FROM admission_queries WHERE reference_code = ?')
      .bind(json.data.referenceCode)
      .first();
    expect(saved).toBeTruthy();
    expect(saved.phone_normalized).toBe('+919876543210');
    expect(saved.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(saved.ip_hash).not.toBe(rawIp);

    const consumedChallenge = await dbStudents
      .prepare('SELECT consumed_at FROM admission_query_otp_challenges WHERE id = ?')
      .bind(issued.challengeId)
      .first();
    expect(consumedChallenge?.consumed_at).toBeTruthy();

    const outboxCount = await dbStudents
      .prepare(
        "SELECT COUNT(*) AS cnt FROM audit_outbox WHERE entity_type IN ('admission_queries', 'admission_query_otp_challenges')"
      )
      .first();
    expect(Number(outboxCount?.cnt ?? 0)).toBe(0);
  });

  it('rejects cross-origin POST with 403 CSRF_ORIGIN_MISMATCH on both otp/request and final submit', async () => {
    const otpRes = await makeOtpRequest(
      { phone: '9876500001' },
      { ip: '203.0.113.11', origin: 'https://evil.example' }
    );
    expect(otpRes.status).toBe(403);
    expect((await otpRes.json()).error.code).toBe('CSRF_ORIGIN_MISMATCH');
    expect(sendOtpMock).not.toHaveBeenCalled();

    const submitRes = await makeSubmitRequest(
      makeEnquiryPayload({
        phone: '9876500001',
        challengeId: '30000000-0000-4000-8000-000000000011',
        otp: '123456',
      }),
      { ip: '203.0.113.11', origin: 'https://evil.example' }
    );
    expect(submitRes.status).toBe(403);
    expect((await submitRes.json()).error.code).toBe('CSRF_ORIGIN_MISMATCH');
  });

  it('silently sinks honeypot submissions on both otp/request and final submit with zero WhatsApp calls or D1 writes', async () => {
    const beforeQueries = await dbStudents.prepare('SELECT COUNT(*) AS cnt FROM admission_queries').first();
    const beforeRl = await dbStudents.prepare('SELECT COUNT(*) AS cnt FROM admission_query_rate_limits').first();
    const beforeOtps = await dbStudents
      .prepare('SELECT COUNT(*) AS cnt FROM admission_query_otp_challenges')
      .first();

    const otpSinkRes = await makeOtpRequest(
      { phone: '9876500002', website: 'https://spam.example' },
      { ip: '203.0.113.12' }
    );
    expect(otpSinkRes.status).toBe(200);
    const otpSinkJson = await otpSinkRes.json();
    expect(otpSinkJson.data).toMatchObject({
      challengeId: expect.any(String),
      cooldownSeconds: 60,
      expiresInSeconds: 300,
      maxAttempts: 5,
    });
    expect(providerSpy).not.toHaveBeenCalled();
    expect(sendOtpMock).not.toHaveBeenCalled();

    const submitSinkRes = await makeSubmitRequest(
      makeEnquiryPayload({
        phone: '9876500002',
        website: 'https://spam.example',
        challengeId: otpSinkJson.data.challengeId,
        otp: '123456',
      }),
      { ip: '203.0.113.12' }
    );
    expect(submitSinkRes.status).toBe(201);
    const submitSinkJson = await submitSinkRes.json();
    expect(submitSinkJson.data.status).toBe('NEW');
    expect(submitSinkJson.data.referenceCode).toMatch(/^ENQ-\d{8}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);

    const afterQueries = await dbStudents.prepare('SELECT COUNT(*) AS cnt FROM admission_queries').first();
    const afterRl = await dbStudents.prepare('SELECT COUNT(*) AS cnt FROM admission_query_rate_limits').first();
    const afterOtps = await dbStudents
      .prepare('SELECT COUNT(*) AS cnt FROM admission_query_otp_challenges')
      .first();
    expect(Number(afterQueries.cnt)).toBe(Number(beforeQueries.cnt));
    expect(Number(afterRl.cnt)).toBe(Number(beforeRl.cnt));
    expect(Number(afterOtps.cnt)).toBe(Number(beforeOtps.cnt));
  });

  it('enforces 60s resend cooldown with 429 RATE_LIMITED, Retry-After, and refunds the new IP slot', async () => {
    const sharedPhone = '9876520001';
    const firstIp = '203.0.113.30';
    const secondIp = '203.0.113.31';

    const res1 = await makeOtpRequest({ phone: sharedPhone }, { ip: firstIp });
    expect(res1.status).toBe(200);

    const res2 = await makeOtpRequest({ phone: sharedPhone }, { ip: secondIp });
    expect(res2.status).toBe(429);
    expect((await res2.json()).error.code).toBe('RATE_LIMITED');
    const retryAfter = Number(res2.headers.get('Retry-After'));
    expect(Number.isFinite(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(sendOtpMock).toHaveBeenCalledTimes(1);

    const secondIpHash = await hashRateLimitKey(SESSION_SECRET, 'adm-otp-ip:', secondIp);
    const ipSlotsAfterRefund = await dbStudents
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM admission_query_rate_limits
         WHERE bucket_type = 'IP' AND key_hash = ?`
      )
      .bind(secondIpHash)
      .first();
    expect(Number(ipSlotsAfterRefund?.cnt ?? -1)).toBe(0);
  });

  it('enforces 3/hour per-mobile OTP cap across rotating IPs and refunds the blocked IP slot', async () => {
    const phone = '9876520002';
    const normalizedPhone = `+91${phone}`;

    for (let i = 1; i <= 3; i += 1) {
      const res = await makeOtpRequest({ phone }, { ip: `203.0.113.4${i}` });
      expect(res.status, `request ${i}`).toBe(200);
      await agePhoneOtpRateLimits(normalizedPhone, 61);
    }

    const fourthIp = '203.0.113.44';
    const res4 = await makeOtpRequest({ phone }, { ip: fourthIp });
    expect(res4.status).toBe(429);
    expect((await res4.json()).error.code).toBe('RATE_LIMITED');
    const retryAfter = Number(res4.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(3600);
    expect(sendOtpMock).toHaveBeenCalledTimes(3);

    const fourthIpHash = await hashRateLimitKey(SESSION_SECRET, 'adm-otp-ip:', fourthIp);
    const fourthIpSlots = await dbStudents
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM admission_query_rate_limits
         WHERE bucket_type = 'IP' AND key_hash = ?`
      )
      .bind(fourthIpHash)
      .first();
    expect(Number(fourthIpSlots?.cnt ?? -1)).toBe(0);
  });

  it('enforces 5/hour per-IP OTP cap across distinct mobiles with 429 RATE_LIMITED', async () => {
    const sharedIp = '203.0.113.50';

    for (let i = 1; i <= 5; i += 1) {
      const res = await makeOtpRequest({ phone: `987651000${i}` }, { ip: sharedIp });
      expect(res.status, `ip request ${i}`).toBe(200);
    }

    const res6 = await makeOtpRequest({ phone: '9876510006' }, { ip: sharedIp });
    expect(res6.status).toBe(429);
    expect((await res6.json()).error.code).toBe('RATE_LIMITED');
    const retryAfter = Number(res6.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(3600);
    expect(sendOtpMock).toHaveBeenCalledTimes(5);
  });

  it('enforces 5 max wrong OTP attempts, invalidates on attempt 5, blocks attempt 6 even with correct OTP, and allows a newly issued OTP', async () => {
    const phone = '9876530001';
    const normalizedPhone = `+91${phone}`;
    const issued = await requestOtpAndCapture(phone, '203.0.113.60');
    expect(issued.res.status).toBe(200);

    const badOtp = wrongOtpDifferentFrom(issued.otp);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await makeSubmitRequest(
        makeEnquiryPayload({ phone, challengeId: issued.challengeId, otp: badOtp }),
        { ip: '203.0.113.60' }
      );
      expect(res.status, `wrong attempt ${attempt}`).toBe(400);
      const json = await res.json();
      expect(json.error.code).toBe('INVALID_OTP');
      expect(json.error.details?.[0]?.attemptsRemaining).toBe(5 - attempt);
    }

    const fifthRes = await makeSubmitRequest(
      makeEnquiryPayload({ phone, challengeId: issued.challengeId, otp: badOtp }),
      { ip: '203.0.113.60' }
    );
    expect(fifthRes.status).toBe(429);
    expect((await fifthRes.json()).error.code).toBe('OTP_MAX_ATTEMPTS');

    const exhaustedRow = await dbStudents
      .prepare('SELECT attempts, invalidated_at FROM admission_query_otp_challenges WHERE id = ?')
      .bind(issued.challengeId)
      .first();
    expect(Number(exhaustedRow?.attempts)).toBe(5);
    expect(exhaustedRow?.invalidated_at).toBeTruthy();

    // Attempt 6 fails even with the correct OTP until a new OTP is issued.
    const sixthRes = await makeSubmitRequest(
      makeEnquiryPayload({ phone, challengeId: issued.challengeId, otp: issued.otp }),
      { ip: '203.0.113.60' }
    );
    expect(sixthRes.status).toBe(429);
    expect((await sixthRes.json()).error.code).toBe('OTP_MAX_ATTEMPTS');

    // Issuing a fresh OTP after cooldown lets the parent verify cleanly.
    await agePhoneOtpRateLimits(normalizedPhone, 61);
    const fresh = await requestOtpAndCapture(phone, '203.0.113.61');
    expect(fresh.res.status).toBe(200);
    const okRes = await makeSubmitRequest(
      makeEnquiryPayload({ phone, challengeId: fresh.challengeId, otp: fresh.otp }),
      { ip: '203.0.113.61' }
    );
    expect(okRes.status).toBe(201);
  });

  it('rejects OTPs expired past 5 minutes with 400 OTP_EXPIRED', async () => {
    const phone = '9876530002';
    const issued = await requestOtpAndCapture(phone, '203.0.113.62');
    expect(issued.res.status).toBe(200);

    const expiredIso = new Date(Date.now() - 1000).toISOString();
    await dbStudents
      .prepare('UPDATE admission_query_otp_challenges SET expires_at = ? WHERE id = ?')
      .bind(expiredIso, issued.challengeId)
      .run();

    const res = await makeSubmitRequest(
      makeEnquiryPayload({ phone, challengeId: issued.challengeId, otp: issued.otp }),
      { ip: '203.0.113.62' }
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('OTP_EXPIRED');
  });

  it('preserves prior valid OTP and refunds only the phone slot on 503 provider outage, while successful resend invalidates the prior OTP', async () => {
    // Part A: 503 outage refunds phone slot only, keeps IP slot consumed, and preserves prior OTP.
    const phoneA = '9876530003';
    const normalizedPhoneA = `+91${phoneA}`;
    const firstOtpA = await requestOtpAndCapture(phoneA, '203.0.113.70');
    expect(firstOtpA.res.status).toBe(200);
    await agePhoneOtpRateLimits(normalizedPhoneA, 61);

    const outageIp = '203.0.113.71';
    sendOtpMock.mockResolvedValueOnce({
      ok: false,
      providerJobId: null,
      status: 'failed',
      errorCode: 'WHATSAPP_NOT_READY',
      httpStatus: 503,
    });
    const outageRes = await makeOtpRequest({ phone: phoneA }, { ip: outageIp });
    expect(outageRes.status).toBe(503);
    expect((await outageRes.json()).error.code).toBe('WHATSAPP_PROVIDER_UNAVAILABLE');

    const phoneAHash = await hashRateLimitKey(SESSION_SECRET, 'adm-otp-phone:', normalizedPhoneA);
    const phoneASlots = await dbStudents
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM admission_query_rate_limits
         WHERE bucket_type = 'PHONE' AND key_hash = ?`
      )
      .bind(phoneAHash)
      .first();
    expect(Number(phoneASlots?.cnt ?? -1)).toBe(1);

    const outageIpHash = await hashRateLimitKey(SESSION_SECRET, 'adm-otp-ip:', outageIp);
    const outageIpSlots = await dbStudents
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM admission_query_rate_limits
         WHERE bucket_type = 'IP' AND key_hash = ?`
      )
      .bind(outageIpHash)
      .first();
    expect(Number(outageIpSlots?.cnt ?? -1)).toBe(1);

    const challengeAAfterOutage = await dbStudents
      .prepare('SELECT invalidated_at FROM admission_query_otp_challenges WHERE id = ?')
      .bind(firstOtpA.challengeId)
      .first();
    expect(challengeAAfterOutage?.invalidated_at).toBeNull();

    const failedChallengeA = await dbStudents
      .prepare(
        `SELECT delivery_status
         FROM admission_query_otp_challenges
         WHERE phone_hash = ? AND id != ?`
      )
      .bind(phoneAHash, firstOtpA.challengeId)
      .first();
    expect(failedChallengeA?.delivery_status).toBe('FAILED');

    const submitPriorRes = await makeSubmitRequest(
      makeEnquiryPayload({ phone: phoneA, challengeId: firstOtpA.challengeId, otp: firstOtpA.otp }),
      { ip: '203.0.113.70' }
    );
    expect(submitPriorRes.status).toBe(201);

    // Part B: Successful resend invalidates the previous OTP challenge and accepts only the new one.
    const phoneB = '9876530004';
    const normalizedPhoneB = `+91${phoneB}`;
    const firstOtpB = await requestOtpAndCapture(phoneB, '203.0.113.72');
    expect(firstOtpB.res.status).toBe(200);
    await agePhoneOtpRateLimits(normalizedPhoneB, 61);

    const secondOtpB = await requestOtpAndCapture(phoneB, '203.0.113.73');
    expect(secondOtpB.res.status).toBe(200);
    expect(secondOtpB.challengeId).not.toBe(firstOtpB.challengeId);

    const invalidatedB = await dbStudents
      .prepare('SELECT invalidated_at FROM admission_query_otp_challenges WHERE id = ?')
      .bind(firstOtpB.challengeId)
      .first();
    expect(invalidatedB?.invalidated_at).toBeTruthy();

    const oldOtpSubmit = await makeSubmitRequest(
      makeEnquiryPayload({ phone: phoneB, challengeId: firstOtpB.challengeId, otp: firstOtpB.otp }),
      { ip: '203.0.113.73' }
    );
    expect(oldOtpSubmit.status).toBe(400);
    expect((await oldOtpSubmit.json()).error.code).toBe('INVALID_OTP');

    const newOtpSubmit = await makeSubmitRequest(
      makeEnquiryPayload({ phone: phoneB, challengeId: secondOtpB.challengeId, otp: secondOtpB.otp }),
      { ip: '203.0.113.73' }
    );
    expect(newOtpSubmit.status).toBe(201);
  });

  it('maps provider 422 recipient rejection to 400 INVALID_WHATSAPP_NUMBER', async () => {
    sendOtpMock.mockResolvedValueOnce({
      ok: false,
      providerJobId: null,
      status: 'failed',
      errorCode: 'INVALID_RECIPIENT',
      httpStatus: 422,
    });

    const res = await makeOtpRequest({ phone: '9876530005' }, { ip: '203.0.113.80' });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('INVALID_WHATSAPP_NUMBER');

    const phoneHash = await hashRateLimitKey(SESSION_SECRET, 'adm-otp-phone:', '+919876530005');
    const failedRow = await dbStudents
      .prepare('SELECT delivery_status FROM admission_query_otp_challenges WHERE phone_hash = ?')
      .bind(phoneHash)
      .first();
    expect(failedRow?.delivery_status).toBe('FAILED');
  });

  it('rejects cross-phone challenge reuse with 400 INVALID_OTP and replay of consumed OTP with 409 CONFLICT', async () => {
    const phoneOwner = '9876530006';
    const otherPhone = '9876530007';
    const issued = await requestOtpAndCapture(phoneOwner, '203.0.113.81');
    expect(issued.res.status).toBe(200);

    const crossPhoneRes = await makeSubmitRequest(
      makeEnquiryPayload({ phone: otherPhone, challengeId: issued.challengeId, otp: issued.otp }),
      { ip: '203.0.113.82' }
    );
    expect(crossPhoneRes.status).toBe(400);
    expect((await crossPhoneRes.json()).error.code).toBe('INVALID_OTP');

    const firstSubmit = await makeSubmitRequest(
      makeEnquiryPayload({ phone: phoneOwner, challengeId: issued.challengeId, otp: issued.otp }),
      { ip: '203.0.113.81' }
    );
    expect(firstSubmit.status).toBe(201);

    const replaySubmit = await makeSubmitRequest(
      makeEnquiryPayload({ phone: phoneOwner, challengeId: issued.challengeId, otp: issued.otp }),
      { ip: '203.0.113.81' }
    );
    expect(replaySubmit.status).toBe(409);
    expect((await replaySubmit.json()).error.code).toBe('CONFLICT');
  });

  it('enforces 1/hour successful enquiry per mobile on both otp/request pre-check and final submit', async () => {
    const phone = '9876530008';
    const normalizedPhone = `+91${phone}`;

    // Pre-check on otp/request after a completed enquiry: 429, zero WhatsApp calls, zero IP slot consumed.
    const issued = await requestOtpAndCapture(phone, '203.0.113.90');
    expect(issued.res.status).toBe(200);
    const submitRes = await makeSubmitRequest(
      makeEnquiryPayload({ phone, challengeId: issued.challengeId, otp: issued.otp }),
      { ip: '203.0.113.90' }
    );
    expect(submitRes.status).toBe(201);

    sendOtpMock.mockClear();
    const blockedIp = '203.0.113.91';
    const precheckRes = await makeOtpRequest({ phone }, { ip: blockedIp });
    expect(precheckRes.status).toBe(429);
    expect((await precheckRes.json()).error.code).toBe('RATE_LIMITED');
    const precheckRetryAfter = Number(precheckRes.headers.get('Retry-After'));
    expect(precheckRetryAfter).toBeGreaterThanOrEqual(1);
    expect(precheckRetryAfter).toBeLessThanOrEqual(3600);
    expect(sendOtpMock).not.toHaveBeenCalled();

    const blockedIpHash = await hashRateLimitKey(SESSION_SECRET, 'adm-otp-ip:', blockedIp);
    const blockedIpSlots = await dbStudents
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM admission_query_rate_limits
         WHERE bucket_type = 'IP' AND key_hash = ?`
      )
      .bind(blockedIpHash)
      .first();
    expect(Number(blockedIpSlots?.cnt ?? -1)).toBe(0);

    // Final-submit guard when an enquiry rate-limit slot lands after OTP issuance.
    const phoneRace = '9876530009';
    const normalizedPhoneRace = `+91${phoneRace}`;
    const raceOtp = await requestOtpAndCapture(phoneRace, '203.0.113.92');
    expect(raceOtp.res.status).toBe(200);

    const raceEnquiryPhoneHash = await hashRateLimitKey(
      SESSION_SECRET,
      'adm-enq-phone:',
      normalizedPhoneRace
    );
    await dbStudents
      .prepare(
        `INSERT INTO admission_query_rate_limits (id, bucket_type, key_hash, created_at)
         VALUES (?, 'PHONE', ?, ?)`
      )
      .bind(crypto.randomUUID(), raceEnquiryPhoneHash, new Date().toISOString())
      .run();

    const raceSubmitRes = await makeSubmitRequest(
      makeEnquiryPayload({ phone: phoneRace, challengeId: raceOtp.challengeId, otp: raceOtp.otp }),
      { ip: '203.0.113.92' }
    );
    expect(raceSubmitRes.status).toBe(429);
    expect((await raceSubmitRes.json()).error.code).toBe('RATE_LIMITED');
    const submitRetryAfter = Number(raceSubmitRes.headers.get('Retry-After'));
    expect(submitRetryAfter).toBeGreaterThanOrEqual(1);
    expect(submitRetryAfter).toBeLessThanOrEqual(3600);

    // Silence unused-var lint if needed by asserting original enquiry hash exists.
    const origEnquiryPhoneHash = await hashRateLimitKey(
      SESSION_SECRET,
      'adm-enq-phone:',
      normalizedPhone
    );
    const origEnquirySlots = await dbStudents
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM admission_query_rate_limits
         WHERE bucket_type = 'PHONE' AND key_hash = ?`
      )
      .bind(origEnquiryPhoneHash)
      .first();
    expect(Number(origEnquirySlots?.cnt ?? 0)).toBe(1);
  });

  it('isolates GET, PATCH, and DELETE /api/v1/admission-queries* to SUPER_ADMIN only', async () => {
    const targetId = '31000000-0000-4000-8000-000000000099';
    const ctxParams = { params: Promise.resolve({ id: targetId }) };

    // Unauthenticated -> 401
    expect(
      (await listAdmissionQueriesRoute(makeJsonRequest('http://localhost:3000/api/v1/admission-queries')))
        .status
    ).toBe(401);
    expect(
      (
        await patchAdmissionQueryRoute(
          makeJsonRequest(`http://localhost:3000/api/v1/admission-queries/${targetId}`, {
            method: 'PATCH',
            body: { status: 'CONTACTED' },
          }),
          ctxParams
        )
      ).status
    ).toBe(401);
    expect(
      (
        await deleteAdmissionQueryRoute(
          makeJsonRequest(`http://localhost:3000/api/v1/admission-queries/${targetId}`, {
            method: 'DELETE',
          }),
          ctxParams
        )
      ).status
    ).toBe(401);

    // Non-SUPER_ADMIN roles -> 403
    for (const [role, token] of [
      ['COACHING_ADMIN', ADMIN_TOKEN],
      ['TEACHER', TEACHER_TOKEN],
      ['PARENT', PARENT_TOKEN],
      ['STUDENT', STUDENT_TOKEN],
    ]) {
      expect(
        (
          await listAdmissionQueriesRoute(
            makeJsonRequest('http://localhost:3000/api/v1/admission-queries', { token })
          )
        ).status,
        `GET ${role}`
      ).toBe(403);
      expect(
        (
          await patchAdmissionQueryRoute(
            makeJsonRequest(`http://localhost:3000/api/v1/admission-queries/${targetId}`, {
              method: 'PATCH',
              token,
              body: { status: 'CONTACTED' },
            }),
            ctxParams
          )
        ).status,
        `PATCH ${role}`
      ).toBe(403);
      expect(
        (
          await deleteAdmissionQueryRoute(
            makeJsonRequest(`http://localhost:3000/api/v1/admission-queries/${targetId}`, {
              method: 'DELETE',
              token,
            }),
            ctxParams
          )
        ).status,
        `DELETE ${role}`
      ).toBe(403);
    }
  });

  it('supports SUPER_ADMIN list/search/filter with global meta.counts, audited PATCH without notes leak, audited DELETE, and 404 on missing ID', async () => {
    await dbStudents.prepare('DELETE FROM admission_queries').run();
    await dbStudents.prepare("DELETE FROM audit_outbox WHERE entity_type = 'admission_queries'").run();

    const rows = [
      {
        id: '32000000-0000-4000-8000-000000000001',
        ref: 'ENQ-20261223-AAA222',
        parent: 'Anil Mehta',
        student: 'Riya Mehta',
        phone: '+919811111111',
        status: 'NEW',
        ts: '2026-12-23T10:00:00.000Z',
      },
      {
        id: '32000000-0000-4000-8000-000000000002',
        ref: 'ENQ-20261223-BBB333',
        parent: 'Priya Nair',
        student: 'Dev Nair',
        phone: '+919822222222',
        status: 'CONTACTED',
        ts: '2026-12-23T11:00:00.000Z',
      },
      {
        id: '32000000-0000-4000-8000-000000000003',
        ref: 'ENQ-20261223-CCC444',
        parent: 'Karan Joshi',
        student: 'Mira Joshi',
        phone: '+919833333333',
        status: 'ADMITTED',
        ts: '2026-12-23T12:00:00.000Z',
      },
    ];

    for (const r of rows) {
      await dbStudents
        .prepare(
          `INSERT INTO admission_queries (
             id, reference_code, parent_name, student_name, target_class,
             program_type, phone_normalized, message, status, admin_notes,
             handled_by_user_id, ip_hash, created_at, updated_at
           ) VALUES (?, ?, ?, ?, 'Class VIII', 'COACHING_ONLY', ?, NULL, ?, NULL, NULL, ?, ?, ?)`
        )
        .bind(r.id, r.ref, r.parent, r.student, r.phone, r.status, 'd'.repeat(64), r.ts, r.ts)
        .run();
    }

    // Pagination check
    const pageRes = await listAdmissionQueriesRoute(
      makeJsonRequest('http://localhost:3000/api/v1/admission-queries?page=1&pageSize=2', {
        token: SUPER_ADMIN_TOKEN,
      })
    );
    expect(pageRes.status).toBe(200);
    const pageJson = await pageRes.json();
    expect(pageJson.data).toHaveLength(2);
    expect(pageJson.pagination).toMatchObject({ page: 1, pageSize: 2, total: 3 });
    expect(pageJson.meta.counts).toEqual({ total: 3, new: 1, contacted: 1, admitted: 1, closed: 0 });
    for (const item of pageJson.data) {
      expect('ip_hash' in item).toBe(false);
      expect('ipHash' in item).toBe(false);
    }

    // Status filter keeps global meta.counts intact
    const filteredRes = await listAdmissionQueriesRoute(
      makeJsonRequest('http://localhost:3000/api/v1/admission-queries?status=CONTACTED', {
        token: SUPER_ADMIN_TOKEN,
      })
    );
    expect(filteredRes.status).toBe(200);
    const filteredJson = await filteredRes.json();
    expect(filteredJson.data).toHaveLength(1);
    expect(filteredJson.data[0].referenceCode).toBe('ENQ-20261223-BBB333');
    expect(filteredJson.pagination.total).toBe(1);
    expect(filteredJson.meta.counts).toEqual({ total: 3, new: 1, contacted: 1, admitted: 1, closed: 0 });

    // Search across referenceCode, studentName, parentName, and phoneNormalized
    for (const [term, expectedId] of [
      ['ENQ-20261223-AAA222', rows[0].id],
      ['Dev Nair', rows[1].id],
      ['Karan Joshi', rows[2].id],
      ['9811111111', rows[0].id],
    ]) {
      const searchRes = await listAdmissionQueriesRoute(
        makeJsonRequest(
          `http://localhost:3000/api/v1/admission-queries?search=${encodeURIComponent(term)}`,
          { token: SUPER_ADMIN_TOKEN }
        )
      );
      expect(searchRes.status).toBe(200);
      const searchJson = await searchRes.json();
      expect(searchJson.data.map((item) => item.id), `search=${term}`).toEqual([expectedId]);
    }

    // PATCH updates status + adminNotes and writes atomic audit_outbox UPDATE without leaking raw notes
    const secretNote = 'Sensitive internal callback note XYZ-991';
    const patchRes = await patchAdmissionQueryRoute(
      makeJsonRequest(`http://localhost:3000/api/v1/admission-queries/${rows[0].id}`, {
        method: 'PATCH',
        token: SUPER_ADMIN_TOKEN,
        body: { status: 'CONTACTED', adminNotes: secretNote },
      }),
      { params: Promise.resolve({ id: rows[0].id }) }
    );
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.data.status).toBe('CONTACTED');
    expect(patchJson.data.adminNotes).toBe(secretNote);

    const updateAuditRow = await dbStudents
      .prepare(
        `SELECT action, new_values
         FROM audit_outbox
         WHERE entity_type = 'admission_queries' AND entity_id = ? AND action = 'UPDATE'
         ORDER BY created_at DESC LIMIT 1`
      )
      .bind(rows[0].id)
      .first();
    expect(updateAuditRow).toBeTruthy();
    expect(updateAuditRow.new_values).not.toContain(secretNote);
    expect(JSON.parse(updateAuditRow.new_values)).toMatchObject({
      status: 'CONTACTED',
      adminNotesUpdated: true,
    });

    // DELETE removes row and writes atomic audit_outbox DELETE
    const delRes = await deleteAdmissionQueryRoute(
      makeJsonRequest(`http://localhost:3000/api/v1/admission-queries/${rows[2].id}`, {
        method: 'DELETE',
        token: SUPER_ADMIN_TOKEN,
      }),
      { params: Promise.resolve({ id: rows[2].id }) }
    );
    expect(delRes.status).toBe(200);
    expect((await delRes.json()).data).toEqual({ id: rows[2].id, deleted: true });

    const deletedCheck = await dbStudents
      .prepare('SELECT id FROM admission_queries WHERE id = ?')
      .bind(rows[2].id)
      .first();
    expect(deletedCheck).toBeNull();

    const deleteAuditRow = await dbStudents
      .prepare(
        `SELECT action
         FROM audit_outbox
         WHERE entity_type = 'admission_queries' AND entity_id = ? AND action = 'DELETE'`
      )
      .bind(rows[2].id)
      .first();
    expect(deleteAuditRow?.action).toBe('DELETE');

    // DELETE missing ID -> 404
    const missingId = '32000000-0000-4000-8000-000000000404';
    const missingRes = await deleteAdmissionQueryRoute(
      makeJsonRequest(`http://localhost:3000/api/v1/admission-queries/${missingId}`, {
        method: 'DELETE',
        token: SUPER_ADMIN_TOKEN,
      }),
      { params: Promise.resolve({ id: missingId }) }
    );
    expect(missingRes.status).toBe(404);
    expect((await missingRes.json()).error.code).toBe('NOT_FOUND');
  });

  it('purges only stale admission_query_rate_limits rows while leaving fresh rate limits and enquiries intact', async () => {
    const staleId = '33000000-0000-4000-8000-000000000001';
    const freshId = '33000000-0000-4000-8000-000000000002';
    const nowMs = Date.now();
    const staleIso = new Date(nowMs - 49 * 60 * 60 * 1000).toISOString();
    const freshIso = new Date(nowMs - 60 * 1000).toISOString();
    const cutoffIso = new Date(nowMs - 48 * 60 * 60 * 1000).toISOString();

    const beforeEnquiries = await dbStudents
      .prepare('SELECT COUNT(*) AS cnt FROM admission_queries')
      .first();

    await dbStudents
      .prepare(
        `INSERT INTO admission_query_rate_limits (id, bucket_type, key_hash, created_at) VALUES
           (?, 'IP', ?, ?),
           (?, 'IP', ?, ?)`
      )
      .bind(staleId, 'e'.repeat(64), staleIso, freshId, 'f'.repeat(64), freshIso)
      .run();

    // Matches purgeAdmissionQueryRateLimits retention SQL in src/worker.js (module-private).
    await dbStudents
      .prepare(
        `DELETE FROM admission_query_rate_limits
         WHERE id IN (
           SELECT id FROM admission_query_rate_limits
           WHERE created_at < ?
           LIMIT ?
         )`
      )
      .bind(cutoffIso, 500)
      .run();

    const staleRow = await dbStudents
      .prepare('SELECT id FROM admission_query_rate_limits WHERE id = ?')
      .bind(staleId)
      .first();
    const freshRow = await dbStudents
      .prepare('SELECT id FROM admission_query_rate_limits WHERE id = ?')
      .bind(freshId)
      .first();
    const afterEnquiries = await dbStudents
      .prepare('SELECT COUNT(*) AS cnt FROM admission_queries')
      .first();

    expect(staleRow).toBeNull();
    expect(freshRow?.id).toBe(freshId);
    expect(Number(afterEnquiries.cnt)).toBe(Number(beforeEnquiries.cnt));
  });
});
