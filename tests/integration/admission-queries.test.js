import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DELETE as deleteAdmissionQueryRoute,
  PATCH as patchAdmissionQueryRoute,
} from '@/app/api/v1/admission-queries/[id]/route';
import { GET as listAdmissionQueriesRoute } from '@/app/api/v1/admission-queries/route';
import { POST as submitPublicAdmissionQueryRoute } from '@/app/api/v1/public/admission-queries/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { hashRateLimitKey } from '@/modules/admission-queries/admission-queries.service';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let dbStudents;
let workerEnvSpy;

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
    workerEnvSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);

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

  afterAll(async () => {
    workerEnvSpy?.mockRestore();
    await ctx?.cleanup?.();
  });

  it('persists a valid public enquiry with hashed IP, receipt-only response, and zero audit_outbox rows', async () => {
    const rawIp = '203.0.113.10';
    const res = await submitPublicAdmissionQueryRoute(
      makeJsonRequest('http://localhost:3000/api/v1/public/admission-queries', {
        method: 'POST',
        ip: rawIp,
        body: makeEnquiryPayload({ phone: '98765 43210' }),
      })
    );

    expect(res.status).toBe(201);
    const json = await res.json();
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

    const outboxCount = await dbStudents
      .prepare("SELECT COUNT(*) AS cnt FROM audit_outbox WHERE entity_type = 'admission_queries'")
      .first();
    expect(Number(outboxCount?.cnt ?? 0)).toBe(0);
  });

  it('rejects cross-origin public POST with 403 CSRF_ORIGIN_MISMATCH', async () => {
    const res = await submitPublicAdmissionQueryRoute(
      makeJsonRequest('http://localhost:3000/api/v1/public/admission-queries', {
        method: 'POST',
        origin: 'https://evil.example',
        ip: '203.0.113.11',
        body: makeEnquiryPayload({ phone: '9876500001' }),
      })
    );

    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.code).toBe('CSRF_ORIGIN_MISMATCH');
  });

  it('silently sinks honeypot submissions without storing data or burning rate limits', async () => {
    const beforeQueries = await dbStudents.prepare('SELECT COUNT(*) AS cnt FROM admission_queries').first();
    const beforeRl = await dbStudents.prepare('SELECT COUNT(*) AS cnt FROM admission_query_rate_limits').first();

    const res = await submitPublicAdmissionQueryRoute(
      makeJsonRequest('http://localhost:3000/api/v1/public/admission-queries', {
        method: 'POST',
        ip: '203.0.113.12',
        body: makeEnquiryPayload({ phone: '9876500002', website: 'https://spam.example' }),
      })
    );

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.data.status).toBe('NEW');
    expect(json.data.referenceCode).toMatch(/^ENQ-\d{8}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);

    const afterQueries = await dbStudents.prepare('SELECT COUNT(*) AS cnt FROM admission_queries').first();
    const afterRl = await dbStudents.prepare('SELECT COUNT(*) AS cnt FROM admission_query_rate_limits').first();
    expect(Number(afterQueries.cnt)).toBe(Number(beforeQueries.cnt));
    expect(Number(afterRl.cnt)).toBe(Number(beforeRl.cnt));
  });

  it('enforces IP burst limit (2/60s) and returns 429 RATE_LIMITED with Retry-After header', async () => {
    const burstIp = '203.0.113.20';

    const res1 = await submitPublicAdmissionQueryRoute(
      makeJsonRequest('http://localhost:3000/api/v1/public/admission-queries', {
        method: 'POST',
        ip: burstIp,
        body: makeEnquiryPayload({ phone: '9876510001' }),
      })
    );
    expect(res1.status).toBe(201);

    const res2 = await submitPublicAdmissionQueryRoute(
      makeJsonRequest('http://localhost:3000/api/v1/public/admission-queries', {
        method: 'POST',
        ip: burstIp,
        body: makeEnquiryPayload({ phone: '9876510002' }),
      })
    );
    expect(res2.status).toBe(201);

    const res3 = await submitPublicAdmissionQueryRoute(
      makeJsonRequest('http://localhost:3000/api/v1/public/admission-queries', {
        method: 'POST',
        ip: burstIp,
        body: makeEnquiryPayload({ phone: '9876510003' }),
      })
    );
    expect(res3.status).toBe(429);
    expect((await res3.json()).error.code).toBe('RATE_LIMITED');
    const retryAfter = Number(res3.headers.get('Retry-After'));
    expect(Number.isFinite(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);
  });

  it('enforces per-phone cooldown (1/60s) across IPs and refunds the new IP rate-limit slot', async () => {
    const sharedPhone = '9876520001';
    const firstIp = '203.0.113.30';
    const secondIp = '203.0.113.31';

    const res1 = await submitPublicAdmissionQueryRoute(
      makeJsonRequest('http://localhost:3000/api/v1/public/admission-queries', {
        method: 'POST',
        ip: firstIp,
        body: makeEnquiryPayload({ phone: sharedPhone }),
      })
    );
    expect(res1.status).toBe(201);

    const res2 = await submitPublicAdmissionQueryRoute(
      makeJsonRequest('http://localhost:3000/api/v1/public/admission-queries', {
        method: 'POST',
        ip: secondIp,
        body: makeEnquiryPayload({ phone: sharedPhone }),
      })
    );
    expect(res2.status).toBe(429);
    expect((await res2.json()).error.code).toBe('RATE_LIMITED');
    const retryAfter = Number(res2.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);

    const secondIpHash = await hashRateLimitKey(SESSION_SECRET, 'adm-ip:', secondIp);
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
