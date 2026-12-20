import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as listStudentInvoicesRoute } from '@/app/api/v1/finance/invoices/route';
import { GET as listStudentPaymentsRoute } from '@/app/api/v1/finance/payments/route';
import { GET as getStudentBalanceRoute } from '@/app/api/v1/finance/students/[studentId]/balance/route';
import { POST as reverseTeacherPaymentRoute } from '@/app/api/v1/finance/teacher-payments/[id]/reverse/route';
import { GET as getTeacherPaymentRoute } from '@/app/api/v1/finance/teacher-payments/[id]/route';
import {
  GET as listTeacherPaymentsRoute,
  POST as createTeacherPaymentRoute,
} from '@/app/api/v1/finance/teacher-payments/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { listTeacherPaymentsService } from '@/modules/finance/finance.service';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;
let dbStudents;
let dbAcademics;
let workerEnvSpy;

const SUPER_ADMIN_TOKEN = 'tp_super_admin_token_123456';
const ADMIN_TOKEN = 'tp_coaching_admin_token_123456';
const TEACHER_1_TOKEN = 'tp_teacher_1_token_123456';
const TEACHER_2_TOKEN = 'tp_teacher_2_token_123456';
const STUDENT_TOKEN = 'tp_student_token_123456';
const PARENT_TOKEN = 'tp_parent_token_123456';

const TEACHER_1_PROFILE_ID = '21000000-0000-4000-8000-000000000001';
const TEACHER_2_PROFILE_ID = '21000000-0000-4000-8000-000000000002';
const STUDENT_1_ID = '22000000-0000-4000-8000-000000000001';
const STUDENT_2_ID = '22000000-0000-4000-8000-000000000002';
const PARENT_1_PROFILE_ID = '23000000-0000-4000-8000-000000000001';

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

describe('Two-Part Finance: Student Fee Isolation & Teacher Payments Integration', () => {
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
           ('10000000-0000-4000-8000-000000000001', 'SUPER_ADMIN', 'Super Admin'),
           ('10000000-0000-4000-8000-000000000002', 'COACHING_ADMIN', 'Coaching Admin'),
           ('10000000-0000-4000-8000-000000000003', 'TEACHER', 'Teacher'),
           ('10000000-0000-4000-8000-000000000004', 'STUDENT', 'Student'),
           ('10000000-0000-4000-8000-000000000005', 'PARENT', 'Parent')`
      )
      .run();

    const users = [
      ['11000000-0000-4000-8000-000000000001', '+919800000001', '10000000-0000-4000-8000-000000000001', SUPER_ADMIN_TOKEN, 'SUPER_ADMIN'],
      ['11000000-0000-4000-8000-000000000002', '+919800000002', '10000000-0000-4000-8000-000000000002', ADMIN_TOKEN, 'COACHING_ADMIN'],
      ['11000000-0000-4000-8000-000000000003', '+919800000003', '10000000-0000-4000-8000-000000000003', TEACHER_1_TOKEN, 'TEACHER'],
      ['11000000-0000-4000-8000-000000000004', '+919800000004', '10000000-0000-4000-8000-000000000003', TEACHER_2_TOKEN, 'TEACHER'],
      ['11000000-0000-4000-8000-000000000005', '+919800000005', '10000000-0000-4000-8000-000000000004', STUDENT_TOKEN, 'STUDENT'],
      ['11000000-0000-4000-8000-000000000006', '+919800000006', '10000000-0000-4000-8000-000000000005', PARENT_TOKEN, 'PARENT'],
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
        `INSERT INTO teacher_profiles (id, user_id, employee_code, full_name, joining_date, employment_status, created_at) VALUES
           (?, '11000000-0000-4000-8000-000000000003', 'EMP-001', 'Prof. Amit Roy', '2025-04-01', 'ACTIVE', ?),
           (?, '11000000-0000-4000-8000-000000000004', 'EMP-002', 'Ms. Neha Sen', '2025-04-01', 'ACTIVE', ?)`
      )
      .bind(TEACHER_1_PROFILE_ID, now, TEACHER_2_PROFILE_ID, now)
      .run();

    await dbStudents
      .prepare(
        `INSERT INTO students (id, user_id, admission_number, full_name, date_of_birth, gender, contact_phone, emergency_contact_name, emergency_contact_phone, lifecycle_status, admission_date, created_at) VALUES
           (?, '11000000-0000-4000-8000-000000000005', 'ADM-TP-1', 'Student One', '2011-05-14', 'Male', '+919800000005', 'Parent One', '+919800000006', 'ACTIVE', '2026-04-01', ?),
           (?, NULL, 'ADM-TP-2', 'Student Two', '2011-06-20', 'Female', '+919800000099', 'Other Parent', '+919800000098', 'ACTIVE', '2026-04-01', ?)`
      )
      .bind(STUDENT_1_ID, now, STUDENT_2_ID, now)
      .run();

    await dbStudents
      .prepare(
        `INSERT INTO parent_profiles (id, user_id, full_name, phone_normalized, relationship_type, created_at)
         VALUES (?, '11000000-0000-4000-8000-000000000006', 'Parent One', '+919800000006', 'Father', ?)`
      )
      .bind(PARENT_1_PROFILE_ID, now)
      .run();

    await dbStudents
      .prepare(
        `INSERT INTO parent_students (id, parent_profile_id, student_id, is_primary, verification_status)
         VALUES (?, ?, ?, 1, 'VERIFIED')`
      )
      .bind(crypto.randomUUID(), PARENT_1_PROFILE_ID, STUDENT_1_ID)
      .run();
  }, 120_000);

  afterAll(async () => {
    workerEnvSpy?.mockRestore();
    await ctx?.cleanup?.();
  });

  it('records teacher payments by Admin, allows Teacher to view only own payouts, and restricts reversal to SUPER_ADMIN', async () => {
    // Admin records a payment for Teacher 1
    const createRes1 = await createTeacherPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          teacherProfileId: TEACHER_1_PROFILE_ID,
          billingMonth: 11,
          billingYear: 2026,
          amountPaise: 2500000, // ₹25,000.00
          paymentDate: '2026-11-30',
          paymentMethod: 'BANK_TRANSFER',
          referenceNumber: 'UTR-2026-1101',
          notes: 'November salary',
        },
      })
    );
    expect(createRes1.status).toBe(201);
    const tp1 = (await createRes1.json()).data;
    expect(tp1.voucherNumber).toBe('TCH-202611-0001');
    expect(tp1.amountPaise).toBe(2500000);
    expect(tp1.teacherName).toBe('Prof. Amit Roy');

    // Admin records a payment for Teacher 2
    const createRes2 = await createTeacherPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          teacherProfileId: TEACHER_2_PROFILE_ID,
          billingMonth: 11,
          billingYear: 2026,
          amountPaise: 1800000,
          paymentDate: '2026-11-30',
          paymentMethod: 'UPI',
        },
      })
    );
    expect(createRes2.status).toBe(201);
    const tp2 = (await createRes2.json()).data;
    expect(tp2.voucherNumber).toBe('TCH-202611-0002');

    // Teacher 1 sees ONLY their own payment
    const t1ListRes = await listTeacherPaymentsRoute(
      makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', { token: TEACHER_1_TOKEN })
    );
    expect(t1ListRes.status).toBe(200);
    const t1ListJson = await t1ListRes.json();
    expect(t1ListJson.data.length).toBe(1);
    expect(t1ListJson.data[0].teacherProfileId).toBe(TEACHER_1_PROFILE_ID);

    // Teacher 1 querying Teacher 2's payouts gets 403 Forbidden
    const t1OtherRes = await listTeacherPaymentsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/finance/teacher-payments?teacherProfileId=${TEACHER_2_PROFILE_ID}`,
        { token: TEACHER_1_TOKEN }
      )
    );
    expect(t1OtherRes.status).toBe(403);

    // Teacher cannot create a teacher payment (403)
    const t1CreateRes = await createTeacherPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', {
        method: 'POST',
        token: TEACHER_1_TOKEN,
        body: {
          teacherProfileId: TEACHER_1_PROFILE_ID,
          billingMonth: 11,
          billingYear: 2026,
          amountPaise: 100000,
          paymentDate: '2026-11-30',
          paymentMethod: 'CASH',
        },
      })
    );
    expect(t1CreateRes.status).toBe(403);

    // COACHING_ADMIN cannot reverse a teacher payment (403)
    const adminRevRes = await reverseTeacherPaymentRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/teacher-payments/${tp1.id}/reverse`, {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: { reason: 'Duplicate entry' },
      }),
      { params: Promise.resolve({ id: tp1.id }) }
    );
    expect(adminRevRes.status).toBe(403);

    // SUPER_ADMIN reverses tp1 cleanly
    const superRevRes = await reverseTeacherPaymentRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/teacher-payments/${tp1.id}/reverse`, {
        method: 'POST',
        token: SUPER_ADMIN_TOKEN,
        body: { reason: 'Entered wrong account' },
      }),
      { params: Promise.resolve({ id: tp1.id }) }
    );
    expect(superRevRes.status).toBe(200);
    const revJson = await superRevRes.json();
    expect(revJson.data.status).toBe('REVERSED');
    expect(revJson.data.reversalReason).toBe('Entered wrong account');
  });

  it('enforces Student Fee Wall (403 for STUDENT/TEACHER) and Parent-only read access to verified linked child', async () => {
    // STUDENT blocked from student fee endpoints AND teacher payment endpoints
    const [stuInvRes, stuPayRes, stuBalRes, stuTpRes] = await Promise.all([
      listStudentInvoicesRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/invoices?studentId=${STUDENT_1_ID}`, {
          token: STUDENT_TOKEN,
        })
      ),
      listStudentPaymentsRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/payments?studentId=${STUDENT_1_ID}`, {
          token: STUDENT_TOKEN,
        })
      ),
      getStudentBalanceRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/students/${STUDENT_1_ID}/balance`, {
          token: STUDENT_TOKEN,
        }),
        { params: Promise.resolve({ studentId: STUDENT_1_ID }) }
      ),
      listTeacherPaymentsRoute(
        makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', { token: STUDENT_TOKEN })
      ),
    ]);
    expect(stuInvRes.status).toBe(403);
    expect(stuPayRes.status).toBe(403);
    expect(stuBalRes.status).toBe(403);
    expect(stuTpRes.status).toBe(403);

    // TEACHER blocked from student fee endpoints
    const teacherStuBalRes = await getStudentBalanceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/students/${STUDENT_1_ID}/balance`, {
        token: TEACHER_1_TOKEN,
      }),
      { params: Promise.resolve({ studentId: STUDENT_1_ID }) }
    );
    expect(teacherStuBalRes.status).toBe(403);

    // PARENT can read linked VERIFIED child's balance & payments (200), blocked from unlinked child (403) & teacher payments (403)
    const [parentLinkedBal, parentLinkedPay, parentUnlinkedBal, parentTpRes] = await Promise.all([
      getStudentBalanceRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/students/${STUDENT_1_ID}/balance`, {
          token: PARENT_TOKEN,
        }),
        { params: Promise.resolve({ studentId: STUDENT_1_ID }) }
      ),
      listStudentPaymentsRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/payments?studentId=${STUDENT_1_ID}`, {
          token: PARENT_TOKEN,
        })
      ),
      getStudentBalanceRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/students/${STUDENT_2_ID}/balance`, {
          token: PARENT_TOKEN,
        }),
        { params: Promise.resolve({ studentId: STUDENT_2_ID }) }
      ),
      listTeacherPaymentsRoute(
        makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', { token: PARENT_TOKEN })
      ),
    ]);
    expect(parentLinkedBal.status).toBe(200);
    expect(parentLinkedPay.status).toBe(200);
    expect(parentUnlinkedBal.status).toBe(403);
    expect(parentTpRes.status).toBe(403);
  });

  it('supports idempotencyKey replay/mismatch, concurrent voucher sequencing without collisions, pre-query 403, and totalPostedPaise accuracy', async () => {
    const dbFinance = ctx.dbs[D1_BINDINGS.FINANCE];
    const idemKey = `tp-idem-${crypto.randomUUID()}`;
    const tpBody = {
      teacherProfileId: TEACHER_1_PROFILE_ID,
      billingMonth: 12,
      billingYear: 2026,
      amountPaise: 125000,
      paymentDate: '2026-12-05',
      paymentMethod: 'BANK_TRANSFER',
      notes: 'December salary',
      idempotencyKey: idemKey,
    };

    const createRes = await createTeacherPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: tpBody,
      })
    );
    expect(createRes.status).toBe(201);
    const createdTp = (await createRes.json()).data;

    // Replay returns 200 with identical id and voucherNumber
    const replayRes = await createTeacherPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: tpBody,
      })
    );
    expect(replayRes.status).toBe(200);
    expect((await replayRes.json()).data.id).toBe(createdTp.id);

    // Mismatch on idempotencyKey -> 409 CONFLICT
    const mismatchRes = await createTeacherPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: { ...tpBody, amountPaise: 130000 },
      })
    );
    expect(mismatchRes.status).toBe(409);

    // Concurrent teacher payments generate unique vouchers cleanly (zero 500 UNIQUE failures)
    const concurrentResults = await Promise.all(
      [1, 2, 3, 4].map((idx) =>
        createTeacherPaymentRoute(
          makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', {
            method: 'POST',
            token: ADMIN_TOKEN,
            body: {
              teacherProfileId: TEACHER_2_PROFILE_ID,
              billingMonth: 12,
              billingYear: 2026,
              amountPaise: 50000 + idx * 100,
              paymentDate: '2026-12-06',
              paymentMethod: 'UPI',
            },
          })
        )
      )
    );
    expect(concurrentResults.every((r) => r.status === 201)).toBe(true);
    const voucherSet = new Set(
      await Promise.all(concurrentResults.map(async (r) => (await r.json()).data.voucherNumber))
    );
    expect(voucherSet.size).toBe(4);

    // Pre-query 403 for STUDENT/PARENT even with invalid query params
    for (const token of [STUDENT_TOKEN, PARENT_TOKEN]) {
      const denied = await listTeacherPaymentsRoute(
        makeRequest('http://localhost:3000/api/v1/finance/teacher-payments?billingMonth=99', { token })
      );
      expect(denied.status).toBe(403);
    }

    // totalPostedPaise matches DB sum of POSTED teacher payments
    const serviceResult = await listTeacherPaymentsService(
      dbFinance,
      testEnv,
      { page: 1, pageSize: 2 }
    );
    const dbSum = await dbFinance
      .prepare("SELECT COALESCE(SUM(amount_paise), 0) AS total FROM teacher_payments WHERE status = 'POSTED'")
      .first('total');
    expect(serviceResult.totalPostedPaise).toBe(Number(dbSum));
  });

  it('ignores hex voucher suffixes starting with a digit, audits reversal details, and enforces GET /teacher-payments/[id] RBAC', async () => {
    const dbFinance = ctx.dbs[D1_BINDINGS.FINANCE];
    const now = new Date().toISOString();

    // Insert synthetic voucher with hex suffix starting with '98' in 2027-01
    const hexId = crypto.randomUUID();
    await dbFinance
      .prepare(
        `INSERT INTO teacher_payments (
           id, voucher_number, teacher_profile_id, billing_month, billing_year,
           amount_paise, payment_date, payment_method, status, recorded_by_user_id, created_at
         ) VALUES (?, 'TCH-202701-98A1B2C3', ?, 1, 2027, 100000, '2027-01-05', 'CASH', 'POSTED', '11000000-0000-4000-8000-000000000001', ?)`
      )
      .bind(hexId, TEACHER_1_PROFILE_ID, now)
      .run();

    // Next voucher in 2027-01 must be 0001 (NOT 0099!)
    const nextRes = await createTeacherPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/teacher-payments', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          teacherProfileId: TEACHER_1_PROFILE_ID,
          billingMonth: 1,
          billingYear: 2027,
          amountPaise: 150000,
          paymentDate: '2027-01-06',
          paymentMethod: 'UPI',
        },
      })
    );
    expect(nextRes.status).toBe(201);
    const nextTp = (await nextRes.json()).data;
    expect(nextTp.voucherNumber).toBe('TCH-202701-0001');

    // GET /teacher-payments/[id] RBAC: Admin & owning Teacher -> 200; other Teacher / Student / Parent -> 403
    const [adminGet, ownerGet, otherTeacherGet, studentGet, parentGet] = await Promise.all([
      getTeacherPaymentRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/teacher-payments/${nextTp.id}`, { token: ADMIN_TOKEN }),
        { params: Promise.resolve({ id: nextTp.id }) }
      ),
      getTeacherPaymentRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/teacher-payments/${nextTp.id}`, { token: TEACHER_1_TOKEN }),
        { params: Promise.resolve({ id: nextTp.id }) }
      ),
      getTeacherPaymentRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/teacher-payments/${nextTp.id}`, { token: TEACHER_2_TOKEN }),
        { params: Promise.resolve({ id: nextTp.id }) }
      ),
      getTeacherPaymentRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/teacher-payments/${nextTp.id}`, { token: STUDENT_TOKEN }),
        { params: Promise.resolve({ id: nextTp.id }) }
      ),
      getTeacherPaymentRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/teacher-payments/${nextTp.id}`, { token: PARENT_TOKEN }),
        { params: Promise.resolve({ id: nextTp.id }) }
      ),
    ]);
    expect(adminGet.status).toBe(200);
    expect(ownerGet.status).toBe(200);
    expect((await ownerGet.json()).data.id).toBe(nextTp.id);
    expect(otherTeacherGet.status).toBe(403);
    expect(studentGet.status).toBe(403);
    expect(parentGet.status).toBe(403);

    // Reverse and verify enriched audit_outbox row
    const revRes = await reverseTeacherPaymentRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/teacher-payments/${nextTp.id}/reverse`, {
        method: 'POST',
        token: SUPER_ADMIN_TOKEN,
        body: { reason: 'Audit snapshot verification' },
      }),
      { params: Promise.resolve({ id: nextTp.id }) }
    );
    expect(revRes.status).toBe(200);

    const outboxRow = await dbFinance
      .prepare(
        "SELECT old_values, new_values FROM audit_outbox WHERE action = 'REVERSAL' AND entity_id = ? LIMIT 1"
      )
      .bind(nextTp.id)
      .first();
    expect(outboxRow).toBeTruthy();
    const oldVals = JSON.parse(outboxRow.old_values);
    const newVals = JSON.parse(outboxRow.new_values);
    expect(oldVals.status).toBe('POSTED');
    expect(oldVals.voucherNumber).toBe('TCH-202701-0001');
    expect(oldVals.amountPaise).toBe(150000);
    expect(oldVals.teacherProfileId).toBe(TEACHER_1_PROFILE_ID);
    expect(newVals.status).toBe('REVERSED');
    expect(newVals.reason).toBe('Audit snapshot verification');
  });
});
