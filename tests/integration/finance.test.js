import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as voidAdjustmentRoute } from '@/app/api/v1/finance/adjustments/[id]/void/route';
import {
  GET as listAdjustmentsRoute,
  POST as createAdjustmentRoute,
} from '@/app/api/v1/finance/adjustments/route';
import {
  GET as listAllocationsRoute,
  POST as createAllocationRoute,
} from '@/app/api/v1/finance/allocations/route';
import {
  GET as getFeeComponentRoute,
  PATCH as updateFeeComponentRoute,
} from '@/app/api/v1/finance/fee-components/[id]/route';
import {
  GET as listFeeComponentsRoute,
  POST as createFeeComponentRoute,
} from '@/app/api/v1/finance/fee-components/route';
import {
  GET as listFeeStructuresRoute,
  POST as createFeeStructureRoute,
} from '@/app/api/v1/finance/fee-structures/route';
import { GET as getInvoiceRoute } from '@/app/api/v1/finance/invoices/[id]/route';
import { POST as generateBulkInvoicesRoute } from '@/app/api/v1/finance/invoices/generate/route';
import {
  GET as listInvoicesRoute,
  POST as generateInvoiceRoute,
} from '@/app/api/v1/finance/invoices/route';
import { GET as getPaymentRoute } from '@/app/api/v1/finance/payments/[id]/route';
import { POST as issuePaymentReceiptRoute } from '@/app/api/v1/finance/payments/[id]/receipt/route';
import {
  GET as listPaymentsRoute,
  POST as createPaymentRoute,
} from '@/app/api/v1/finance/payments/route';
import { GET as getReceiptRoute } from '@/app/api/v1/finance/receipts/[id]/route';
import {
  GET as listReversalsRoute,
  POST as createReversalRoute,
} from '@/app/api/v1/finance/reversals/route';
import { GET as getStudentFeeAssignmentRoute } from '@/app/api/v1/finance/student-fee-assignments/[id]/route';
import {
  GET as listAssignmentsRoute,
  POST as createAssignmentRoute,
} from '@/app/api/v1/finance/student-fee-assignments/route';
import { GET as getStudentBalanceRoute } from '@/app/api/v1/finance/students/[studentId]/balance/route';
import { GET as getStudentLedgerRoute } from '@/app/api/v1/finance/students/[studentId]/ledger/route';
import { listInvoicesPaginated } from '@/modules/finance/finance.repository';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { D1_BINDINGS } from '@/lib/cloudflare/bindings';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let testEnv;
let dbIdentity;

let workerEnvSpy;

const SUPER_ADMIN_TOKEN = 'b8_superadmin_token_123456';
const ADMIN_TOKEN = 'b8_admin_token_123456';
const TEACHER_TOKEN = 'b8_teacher_token_123456';
const STUDENT_TOKEN = 'b8_student_token_123456';
const PARENT_TOKEN = 'b8_parent_token_123456';

const SEED_SESSION_2026 = '16000000-0000-4000-8000-000000000002';
const SEED_CLASS_10 = '17000000-0000-4000-8000-000000000002';
const SEED_CLASS_11 = '17000000-0000-4000-8000-000000000003';

const SEED_STUDENT_AARAV = '14000000-0000-4000-8000-000000000001';
const SEED_STUDENT_DIYA = '14000000-0000-4000-8000-000000000002';
const SEED_STUDENT_KABIR = '14000000-0000-4000-8000-000000000003';

const SEED_ENROLLMENT_AARAV_10 = '1a000000-0000-4000-8000-000000000002';
const SEED_ENROLLMENT_DIYA_09 = '1a000000-0000-4000-8000-000000000003';

const SEED_COMP_COACHING = '28000000-0000-4000-8000-000000000001';
const SEED_COMP_MESS = '28000000-0000-4000-8000-000000000002';
const SEED_INVOICE_AARAV = '2b000000-0000-4000-8000-000000000001';
const SEED_INVOICE_DIYA = '2b000000-0000-4000-8000-000000000003';

function makeRequest(url, { method = 'GET', token = ADMIN_TOKEN, body } = {}) {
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

describe('Phase B8 Finance Multi-D1 Integration', () => {
  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: true });
    testEnv = {
      ...ctx.env,
      SESSION_SECRET: 'integration_test_session_secret_32chars',
      ENVIRONMENT: 'test',
    };
    dbIdentity = ctx.dbs[D1_BINDINGS.IDENTITY];


    workerEnvSpy = vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(testEnv);

    const futureExpiry = new Date(Date.now() + 86_400_000).toISOString();
    const now = new Date().toISOString();
    const sessionSpecs = [
      { userId: '11000000-0000-4000-8000-000000000001', token: SUPER_ADMIN_TOKEN },
      { userId: '11000000-0000-4000-8000-000000000002', token: ADMIN_TOKEN },
      { userId: '11000000-0000-4000-8000-000000000003', token: TEACHER_TOKEN },
      { userId: '11000000-0000-4000-8000-000000000005', token: STUDENT_TOKEN },
      { userId: '11000000-0000-4000-8000-000000000006', token: PARENT_TOKEN },
    ];

    await dbIdentity.batch(
      await Promise.all(
        sessionSpecs.map(async (s) =>
          dbIdentity
            .prepare(
              `INSERT INTO sessions (id, user_id, token_hash, ip_address, user_agent, expires_at, created_at)
               VALUES (?, ?, ?, '127.0.0.1', 'vitest', ?, ?)`
            )
            .bind(
              crypto.randomUUID(),
              s.userId,
              await hashSessionToken(s.token, testEnv.SESSION_SECRET),
              futureExpiry,
              now
            )
        )
      )
    );
  }, 120_000);

  afterAll(async () => {
    workerEnvSpy?.mockRestore();
    if (ctx) {
      await ctx.cleanup();
    }
  }, 30_000);

  it('supports fee components, fee structures (with DB_ACADEMICS validation), and student fee assignments', async () => {
    const listCompRes = await listFeeComponentsRoute(
      makeRequest('http://localhost:3000/api/v1/finance/fee-components')
    );
    expect(listCompRes.status).toBe(200);
    const listCompBody = await listCompRes.json();
    expect(listCompBody.data.length).toBeGreaterThanOrEqual(3);

    const SEED_COMP_OTHER = '28000000-0000-4000-8000-000000000003';

    // Duplicate component code ('OTHER' is already seeded) returns 409
    const dupCompRes = await createFeeComponentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/fee-components', {
        method: 'POST',
        body: { code: 'OTHER', name: 'Lab Kit Fee', description: 'Science lab materials' },
      })
    );
    expect(dupCompRes.status).toBe(409);

    const getCompRes = await getFeeComponentRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/fee-components/${SEED_COMP_OTHER}`),
      { params: Promise.resolve({ id: SEED_COMP_OTHER }) }
    );
    expect(getCompRes.status).toBe(200);

    const patchCompRes = await updateFeeComponentRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/fee-components/${SEED_COMP_OTHER}`, {
        method: 'PATCH',
        body: { name: 'Updated Other Fee' },
      }),
      { params: Promise.resolve({ id: SEED_COMP_OTHER }) }
    );
    expect(patchCompRes.status).toBe(200);
    expect((await patchCompRes.json()).data.name).toBe('Updated Other Fee');

    // Reject nonexistent academicSessionId
    const badStructRes = await createFeeStructureRoute(
      makeRequest('http://localhost:3000/api/v1/finance/fee-structures', {
        method: 'POST',
        body: {
          academicSessionId: '99999999-0000-4000-8000-000000000001',
          classId: SEED_CLASS_10,
          feeComponentId: SEED_COMP_OTHER,
          defaultAmountPaise: 150000,
        },
      })
    );
    expect(badStructRes.status).toBe(400);

    const goodStructRes = await createFeeStructureRoute(
      makeRequest('http://localhost:3000/api/v1/finance/fee-structures', {
        method: 'POST',
        body: {
          academicSessionId: SEED_SESSION_2026,
          classId: SEED_CLASS_11,
          feeComponentId: SEED_COMP_OTHER,
          defaultAmountPaise: 150000,
          effectiveFrom: '2026-04-01',
        },
      })
    );
    expect(goodStructRes.status).toBe(201);

    const listStructRes = await listFeeStructuresRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/fee-structures?academicSessionId=${SEED_SESSION_2026}`)
    );
    expect(listStructRes.status).toBe(200);

    // Student fee assignment with DB_STUDENTS enrollment validation
    const assignRes = await createAssignmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/student-fee-assignments', {
        method: 'POST',
        body: {
          enrollmentId: SEED_ENROLLMENT_AARAV_10,
          feeComponentId: SEED_COMP_OTHER,
          customAmountPaise: 100000,
          reason: 'Sibling discount',
          effectiveFrom: '2026-04-01',
        },
      })
    );
    expect(assignRes.status).toBe(201);

    const listAssignRes = await listAssignmentsRoute(
      makeRequest(
        `http://localhost:3000/api/v1/finance/student-fee-assignments?enrollmentId=${SEED_ENROLLMENT_AARAV_10}`
      )
    );
    expect(listAssignRes.status).toBe(200);
  });

  it('generates invoices atomically, processes payments with idempotency replay, allocations, and over-allocation rejection', async () => {
    // Generate new invoice for Diya (month 6, year 2026)
    const invRes = await generateInvoiceRoute(
      makeRequest('http://localhost:3000/api/v1/finance/invoices', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          enrollmentId: SEED_ENROLLMENT_DIYA_09,
          billingMonth: 6,
          billingYear: 2026,
          invoiceType: 'COMBINED',
          dueDate: '2026-06-10',
          items: [
            { feeComponentId: SEED_COMP_COACHING, description: 'Coaching June', amountPaise: 400000 },
            { feeComponentId: SEED_COMP_MESS, description: 'Mess June', amountPaise: 200000 },
          ],
        },
      })
    );
    expect(invRes.status).toBe(201);
    const invoice = (await invRes.json()).data;
    expect(invoice.totalAmountPaise).toBe(600000);
    expect(invoice.items).toHaveLength(2);
    expect(invoice.status).toBe('UNPAID');

    // Duplicate billing period + type rejected with 409
    const dupInvRes = await generateInvoiceRoute(
      makeRequest('http://localhost:3000/api/v1/finance/invoices', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          enrollmentId: SEED_ENROLLMENT_DIYA_09,
          billingMonth: 6,
          billingYear: 2026,
          invoiceType: 'COMBINED',
          dueDate: '2026-06-10',
        },
      })
    );
    expect(dupInvRes.status).toBe(409);

    // Partial payment with idempotency key
    const idemKey = `pay-diya-${crypto.randomUUID()}`;
    const payRes = await createPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/payments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          amountPaidPaise: 250000,
          paymentMethod: 'UPI',
          transactionReference: 'UPI-998877',
          idempotencyKey: idemKey,
          paymentDate: '2026-06-05',
          allocations: [{ invoiceId: invoice.id, allocatedAmountPaise: 250000 }],
        },
      })
    );
    expect(payRes.status).toBe(201);
    const payBody = await payRes.json();
    expect(payBody.data.idempotentReplay).toBe(false);
    expect(payBody.data.payment.receipt.status).toBe('ISSUED');

    // Idempotent replay returns 200 with same payment without duplicating
    const replayRes = await createPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/payments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          amountPaidPaise: 250000,
          paymentMethod: 'UPI',
          idempotencyKey: idemKey,
          paymentDate: '2026-06-05',
        },
      })
    );
    expect(replayRes.status).toBe(200);
    const replayBody = await replayRes.json();
    expect(replayBody.data.idempotentReplay).toBe(true);
    expect(replayBody.data.payment.id).toBe(payBody.data.payment.id);

    // Invoice is now PARTIALLY_PAID
    const invCheck = await getInvoiceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/invoices/${invoice.id}`),
      { params: Promise.resolve({ id: invoice.id }) }
    );
    expect(invCheck.status).toBe(200);
    const invCheckData = (await invCheck.json()).data;
    expect(invCheckData.status).toBe('PARTIALLY_PAID');
    expect(invCheckData.paidPaise).toBe(250000);
    expect(invCheckData.outstandingPaise).toBe(350000);

    // Over-allocation on a standalone payment should fail with 409
    const unallocatedPayRes = await createPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/payments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          amountPaidPaise: 500000,
          paymentMethod: 'CASH',
          paymentDate: '2026-06-06',
        },
      })
    );
    expect(unallocatedPayRes.status).toBe(201);
    const unallocatedPayId = (await unallocatedPayRes.json()).data.payment.id;

    const overAllocRes = await createAllocationRoute(
      makeRequest('http://localhost:3000/api/v1/finance/allocations', {
        method: 'POST',
        body: {
          paymentId: unallocatedPayId,
          invoiceId: invoice.id,
          allocatedAmountPaise: 400000,
        },
      })
    );
    expect(overAllocRes.status).toBe(409);

    // Exact remaining allocation completes invoice -> PAID
    const exactAllocRes = await createAllocationRoute(
      makeRequest('http://localhost:3000/api/v1/finance/allocations', {
        method: 'POST',
        body: {
          paymentId: unallocatedPayId,
          invoiceId: invoice.id,
          allocatedAmountPaise: 350000,
        },
      })
    );
    expect(exactAllocRes.status).toBe(201);

    const paidInvCheck = await getInvoiceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/invoices/${invoice.id}`),
      { params: Promise.resolve({ id: invoice.id }) }
    );
    expect((await paidInvCheck.json()).data.status).toBe('PAID');

    const listAllocRes = await listAllocationsRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/allocations?invoiceId=${invoice.id}`)
    );
    expect(listAllocRes.status).toBe(200);
    expect((await listAllocRes.json()).data).toHaveLength(2);
  });

  it('supports signed fee adjustments, voiding, and SUPER_ADMIN-only full payment reversals with receipt voiding', async () => {
    // Apply a waiver (-100000 paise) on Diya's seeded UNPAID invoice (500000 paise)
    const adjRes = await createAdjustmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/adjustments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          enrollmentId: SEED_ENROLLMENT_DIYA_09,
          invoiceId: SEED_INVOICE_DIYA,
          adjustmentType: 'WAIVER',
          amountPaise: -100000,
          reason: 'Financial aid waiver',
        },
      })
    );
    expect(adjRes.status).toBe(201);
    const adjData = (await adjRes.json()).data;
    expect(adjData.amountPaise).toBe(-100000);

    // Invoice adjusted total should be 210000 paise (310000 - 100000)
    const invAfterAdj = await getInvoiceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/invoices/${SEED_INVOICE_DIYA}`),
      { params: Promise.resolve({ id: SEED_INVOICE_DIYA }) }
    );
    const invAfterAdjData = (await invAfterAdj.json()).data;
    expect(invAfterAdjData.netPayablePaise).toBe(210000);

    // Void the adjustment -> restores adjusted total to 500000
    const voidRes = await voidAdjustmentRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/adjustments/${adjData.id}/void`, {
        method: 'POST',
        body: { voidReason: 'Entered on wrong month' },
      }),
      { params: Promise.resolve({ id: adjData.id }) }
    );
    expect(voidRes.status).toBe(200);
    expect((await voidRes.json()).data.status).toBe('VOIDED');

    const listAdjRes = await listAdjustmentsRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/adjustments?invoiceId=${SEED_INVOICE_DIYA}`)
    );
    expect(listAdjRes.status).toBe(200);

    // Pay Kabir's remaining balance on a fresh payment and test SUPER_ADMIN-only reversal
    const kabirInvRes = await getInvoiceRoute(
      makeRequest('http://localhost:3000/api/v1/finance/invoices/2b000000-0000-4000-8000-000000000002'),
      { params: Promise.resolve({ id: '2b000000-0000-4000-8000-000000000002' }) }
    );
    const kabirOutstanding = (await kabirInvRes.json()).data.outstandingPaise;
    expect(kabirOutstanding).toBeGreaterThan(0);

    const kabirPayRes = await createPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/payments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_KABIR,
          amountPaidPaise: kabirOutstanding,
          paymentMethod: 'BANK_TRANSFER',
          paymentDate: '2026-06-07',
          allocations: [
            {
              invoiceId: '2b000000-0000-4000-8000-000000000002',
              allocatedAmountPaise: kabirOutstanding,
            },
          ],
        },
      })
    );
    expect(kabirPayRes.status).toBe(201);
    const kabirPayment = (await kabirPayRes.json()).data.payment;

    // COACHING_ADMIN cannot reverse payments
    const adminRevRes = await createReversalRoute(
      makeRequest('http://localhost:3000/api/v1/finance/reversals', {
        method: 'POST',
        token: ADMIN_TOKEN,
        body: {
          paymentId: kabirPayment.id,
          reason: 'Chargeback',
        },
      })
    );
    expect(adminRevRes.status).toBe(403);

    // Partial reversal amount rejected with 400
    const partialRevRes = await createReversalRoute(
      makeRequest('http://localhost:3000/api/v1/finance/reversals', {
        method: 'POST',
        token: SUPER_ADMIN_TOKEN,
        body: {
          paymentId: kabirPayment.id,
          reversedAmountPaise: 100000,
          reason: 'Partial not allowed',
        },
      })
    );
    expect(partialRevRes.status).toBe(400);

    // SUPER_ADMIN full reversal succeeds, voids receipt, and restores invoice status
    const revRes = await createReversalRoute(
      makeRequest('http://localhost:3000/api/v1/finance/reversals', {
        method: 'POST',
        token: SUPER_ADMIN_TOKEN,
        body: {
          paymentId: kabirPayment.id,
          reason: 'NEFT returned by bank',
        },
      })
    );
    expect(revRes.status).toBe(201);

    // Duplicate reversal blocked with 409
    const dupRevRes = await createReversalRoute(
      makeRequest('http://localhost:3000/api/v1/finance/reversals', {
        method: 'POST',
        token: SUPER_ADMIN_TOKEN,
        body: {
          paymentId: kabirPayment.id,
          reason: 'Duplicate',
        },
      })
    );
    expect(dupRevRes.status).toBe(409);

    // Receipt is VOIDED
    const receiptRes = await getReceiptRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/receipts/${kabirPayment.receipt.id}`),
      { params: Promise.resolve({ id: kabirPayment.receipt.id }) }
    );
    expect(receiptRes.status).toBe(200);
    expect((await receiptRes.json()).data.status).toBe('VOIDED');

    // Payment status is REVERSED
    const payCheckRes = await getPaymentRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/payments/${kabirPayment.id}`),
      { params: Promise.resolve({ id: kabirPayment.id }) }
    );
    expect(payCheckRes.status).toBe(200);
    expect((await payCheckRes.json()).data.status).toBe('REVERSED');

    const listRevRes = await listReversalsRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/reversals?paymentId=${kabirPayment.id}`)
    );
    expect(listRevRes.status).toBe(200);
    expect((await listRevRes.json()).data).toHaveLength(1);

  });

  it('enforces Student Fee Wall (403), Teacher isolation (403), and Parent VERIFIED read-only access', async () => {
    // STUDENT blocked on all finance endpoints (Student Fee Wall)
    const studentBalRes = await getStudentBalanceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/students/${SEED_STUDENT_AARAV}/balance`, {
        token: STUDENT_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_AARAV }) }
    );
    expect(studentBalRes.status).toBe(403);

    const studentInvRes = await listInvoicesRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/invoices?studentId=${SEED_STUDENT_AARAV}`, {
        token: STUDENT_TOKEN,
      })
    );
    expect(studentInvRes.status).toBe(403);

    // TEACHER blocked on finance endpoints
    const teacherBalRes = await getStudentBalanceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/students/${SEED_STUDENT_AARAV}/balance`, {
        token: TEACHER_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_AARAV }) }
    );
    expect(teacherBalRes.status).toBe(403);

    // PARENT allowed read-only access for VERIFIED linked child (Aarav)
    const parentBalRes = await getStudentBalanceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/students/${SEED_STUDENT_AARAV}/balance`, {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_AARAV }) }
    );
    expect(parentBalRes.status).toBe(200);
    const parentBal = (await parentBalRes.json()).data;
    expect(parentBal.studentId).toBe(SEED_STUDENT_AARAV);

    const parentInvRes = await getInvoiceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/invoices/${SEED_INVOICE_AARAV}`, {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ id: SEED_INVOICE_AARAV }) }
    );
    expect(parentInvRes.status).toBe(200);

    // PARENT blocked on unlinked child (Kabir)
    const parentUnlinkedBal = await getStudentBalanceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/students/${SEED_STUDENT_KABIR}/balance`, {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_KABIR }) }
    );
    expect(parentUnlinkedBal.status).toBe(403);

    const parentUnlinkedInv = await getInvoiceRoute(
      makeRequest('http://localhost:3000/api/v1/finance/invoices/2b000000-0000-4000-8000-000000000002', {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ id: '2b000000-0000-4000-8000-000000000002' }) }
    );
    expect(parentUnlinkedInv.status).toBe(403);

    // PARENT cannot mutate finance
    const parentPayRes = await listPaymentsRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/payments?studentId=${SEED_STUDENT_AARAV}`, {
        token: PARENT_TOKEN,
      })
    );
    expect(parentPayRes.status).toBe(200);

    const { data: parentPayments } = await parentPayRes.json();
    const receipt = parentPayments.find((payment) => payment.receipt)?.receipt;
    expect(receipt).toMatchObject({ receiptNumber: 'REC-202611-0001', status: 'ISSUED' });
    const parentReceipt = await getReceiptRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/receipts/${receipt.id}`, { token: PARENT_TOKEN }),
      { params: Promise.resolve({ id: receipt.id }) }
    );
    expect(parentReceipt.status).toBe(200);
    expect((await parentReceipt.json()).data.allocations).toEqual([
      expect.objectContaining({ invoiceNumber: 'INV-202611-0001', allocatedAmountPaise: 360000 }),
    ]);
    const otherReceiptId = '2f000000-0000-4000-8000-000000000002';
    const otherReceipt = await getReceiptRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/receipts/${otherReceiptId}`, { token: PARENT_TOKEN }),
      { params: Promise.resolve({ id: otherReceiptId }) }
    );
    expect(otherReceipt.status).toBe(403);


    const parentMutateRes = await createPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/payments', {
        method: 'POST',
        token: PARENT_TOKEN,
        body: {
          studentId: SEED_STUDENT_AARAV,
          amountPaidPaise: 10000,
          paymentMethod: 'UPI',
          paymentDate: '2026-06-08',
        },
      })
    );
    expect(parentMutateRes.status).toBe(403);
  });

  it('keeps outstanding amounts invoice-scoped in the parent fee statement', async () => {
    const db = ctx.dbs[D1_BINDINGS.FINANCE];
    const amount = 10000;
    const timestamp = '2026-12-01T00:00:00.000Z';
    await db.batch([
      db.prepare(
        `INSERT INTO invoices (id, invoice_number, student_id, enrollment_id, billing_month,
          billing_year, invoice_type, total_amount_paise, due_date, created_at)
          VALUES (?, 'INV-BALANCE-FIXTURE', ?, ?, 12, 2026, 'COMBINED', ?, '2026-12-10', ?)`
      ).bind(crypto.randomUUID(), SEED_STUDENT_AARAV, SEED_ENROLLMENT_AARAV_10, amount, timestamp),
      db.prepare(
        `INSERT INTO payments (id, student_id, amount_paid_paise, payment_method, payment_date, created_at, status)
         VALUES (?, ?, ?, 'CASH', '2026-12-01', ?, 'POSTED')`
      ).bind(crypto.randomUUID(), SEED_STUDENT_AARAV, amount, timestamp),
    ]);
    const balance = await getStudentBalanceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/students/${SEED_STUDENT_AARAV}/balance`, { token: PARENT_TOKEN }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_AARAV }) }
    );
    expect(balance.status).toBe(200);
    expect((await balance.json()).data).toMatchObject({
      netPayablePaise: 370000,
      totalPaidPaise: 360000,
      outstandingPaise: amount,
      unallocatedCreditPaise: amount,
    });
  });

  it('fails closed when DB_FINANCE or DB_STUDENTS binding is unavailable', async () => {
    const partialEnv = { ...testEnv, DB_FINANCE: undefined };
    workerEnvSpy.mockResolvedValueOnce(partialEnv);

    const noFinanceRes = await listFeeComponentsRoute(
      makeRequest('http://localhost:3000/api/v1/finance/fee-components')
    );
    expect(noFinanceRes.status).toBe(503);

    const partialStudentsEnv = { ...testEnv, DB_STUDENTS: undefined };
    workerEnvSpy.mockResolvedValueOnce(partialStudentsEnv);

    const noStudentsRes = await getStudentBalanceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/students/${SEED_STUDENT_AARAV}/balance`, {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_AARAV }) }
    );
    expect(noStudentsRes.status).toBe(503);
  });
  it('enforces invoice and payment ceilings during simultaneous writes and reversals', async () => {
    const dbFinance = ctx.dbs[D1_BINDINGS.FINANCE];
    const invoiceIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const timestamp = new Date().toISOString();
    await dbFinance.batch(invoiceIds.map((id, index) => dbFinance.prepare(
      `INSERT INTO invoices (
         id, invoice_number, student_id, enrollment_id, billing_month, billing_year,
         invoice_type, total_amount_paise, due_date, created_at
       ) VALUES (?, ?, ?, ?, ?, 2027, 'COMBINED', 10000, '2027-12-10', ?)`
    ).bind(id, `INV-CONCURRENCY-${index}`, SEED_STUDENT_DIYA, SEED_ENROLLMENT_DIYA_09, index + 1, timestamp)));

    const postPayment = (allocations) => createPaymentRoute(makeRequest(
      'http://localhost:3000/api/v1/finance/payments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          amountPaidPaise: 10000,
          paymentMethod: 'CASH',
          paymentDate: '2027-12-01',
          allocations,
          issueReceipt: true,
          idempotencyKey: crypto.randomUUID(),
        },
      }
    ));
    const allocate = (invoiceId) => ({ invoiceId, allocatedAmountPaise: 7000 });
    const concurrentPayments = await Promise.all([
      postPayment([allocate(invoiceIds[0])]),
      postPayment([allocate(invoiceIds[0])]),
    ]);
    expect(concurrentPayments.map((result) => result.status).sort()).toEqual([201, 409]);
    const { payment } = (await concurrentPayments.find((result) => result.ok).json()).data;

    async function statusFor(invoiceId) {
      return dbFinance.prepare('SELECT status FROM invoices WHERE id = ?').bind(invoiceId).first('status');
    }
    expect(await statusFor(invoiceIds[0])).toBe('PARTIALLY_PAID');
    const posted = await dbFinance.prepare(
      "SELECT COUNT(*) AS total FROM payments WHERE payment_date = '2027-12-01'"
    ).first('total');
    expect(posted).toBe(1);
    expect(await dbFinance.prepare(
      "SELECT COUNT(*) AS total FROM audit_outbox WHERE action = 'ALLOCATION' AND entity_type = 'PAYMENT' AND entity_id = ?"
    ).bind(payment.id).first('total')).toBe(1);


    const receipt = payment.receipt;
    const reverse = () => createReversalRoute(makeRequest(
      'http://localhost:3000/api/v1/finance/reversals', {
        method: 'POST',
        token: SUPER_ADMIN_TOKEN,
        body: { paymentId: payment.id, reason: 'Concurrent reversal fixture' },
      }
    ));
    const reversals = await Promise.all([reverse(), reverse()]);
    expect(reversals.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(await statusFor(invoiceIds[0])).toBe('UNPAID');
    expect(await dbFinance.prepare('SELECT status FROM receipts WHERE id = ?')
      .bind(receipt.id).first('status')).toBe('VOIDED');
    expect(await dbFinance.prepare('SELECT COUNT(*) AS total FROM payment_allocations WHERE payment_id = ?')
      .bind(payment.id).first('total')).toBe(1);
    expect(await dbFinance.prepare(
      "SELECT COUNT(*) AS total FROM audit_outbox WHERE action = 'REVERSAL' AND entity_id = ?"
    ).bind(payment.id).first('total')).toBe(1);


    const unallocated = (await (await postPayment([])).json()).data.payment;
    const concurrentAllocations = await Promise.all(invoiceIds.slice(1).map((invoiceId) =>
      createAllocationRoute(makeRequest('http://localhost:3000/api/v1/finance/allocations', {
        method: 'POST',
        body: { paymentId: unallocated.id, ...allocate(invoiceId) },
      }))
    ));
    expect(concurrentAllocations.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(await dbFinance.prepare(
      'SELECT SUM(allocated_amount_paise) AS total FROM payment_allocations WHERE payment_id = ?'
    ).bind(unallocated.id).first('total')).toBe(7000);

    const otherInvoice = await dbFinance.prepare(
      "SELECT id FROM invoices WHERE id IN (?, ?) AND status = 'UNPAID'"
    ).bind(...invoiceIds.slice(1)).first('id');
    const insertAllocation = (paymentId, invoiceId) => dbFinance.prepare(
      'INSERT INTO payment_allocations (id, payment_id, invoice_id, allocated_amount_paise, created_at) VALUES (?, ?, ?, ?, ?)'
    ).bind(crypto.randomUUID(), paymentId, invoiceId, 7000, timestamp).run();
    await expect(insertAllocation(unallocated.id, otherInvoice)).rejects.toThrow('ALLOCATION_EXCEEDS_PAYMENT');
    await expect(insertAllocation(payment.id, otherInvoice)).rejects.toThrow('ALLOCATION_PAYMENT_UNAVAILABLE');
  });

  it('enforces net_paise >= paid_paise and net_paise >= 0 triggers, adjustment enrollmentId check, and idempotency mismatch/replay', async () => {
    const dbFinance = ctx.dbs[D1_BINDINGS.FINANCE];
    const invId = crypto.randomUUID();
    const ts = '2026-12-05T00:00:00.000Z';
    await dbFinance
      .prepare(
        `INSERT INTO invoices (
           id, invoice_number, student_id, enrollment_id, billing_month, billing_year,
           invoice_type, total_amount_paise, due_date, created_at
         ) VALUES (?, 'INV-ADJ-GUARD-1', ?, ?, 8, 2028, 'COMBINED', 10000, '2028-08-10', ?)`
      )
      .bind(invId, SEED_STUDENT_DIYA, SEED_ENROLLMENT_DIYA_09, ts)
      .run();

    // Cross-enrollment adjustment rejected
    const wrongEnrRes = await createAdjustmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/adjustments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          enrollmentId: SEED_ENROLLMENT_AARAV_10,
          invoiceId: invId,
          adjustmentType: 'WAIVER',
          amountPaise: -1000,
          reason: 'Mismatched enrollment',
        },
      })
    );
    expect(wrongEnrRes.status).toBe(400);

    // Waiver exceeding totalAmountPaise (net < 0) -> 409 CONFLICT
    const negativeNetRes = await createAdjustmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/adjustments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          enrollmentId: SEED_ENROLLMENT_DIYA_09,
          invoiceId: invId,
          adjustmentType: 'WAIVER',
          amountPaise: -12000,
          reason: 'Over total waiver',
        },
      })
    );
    expect(negativeNetRes.status).toBe(409);

    // Pay 7000 against the 10000 invoice
    const payIdem = `pay-guard-${crypto.randomUUID()}`;
    const payRes = await createPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/payments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          amountPaidPaise: 7000,
          paymentMethod: 'CASH',
          paymentDate: '2028-08-05',
          allocations: [{ invoiceId: invId, allocatedAmountPaise: 7000 }],
          idempotencyKey: payIdem,
        },
      })
    );
    expect(payRes.status).toBe(201);
    const createdPaymentId = (await payRes.json()).data.payment.id;

    // Idempotency replay with different amount -> 409 CONFLICT
    const payMismatchRes = await createPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/payments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          amountPaidPaise: 7500,
          paymentMethod: 'CASH',
          paymentDate: '2028-08-05',
          idempotencyKey: payIdem,
        },
      })
    );
    expect(payMismatchRes.status).toBe(409);

    // Waiver reducing net below paid (10000 - 4000 = 6000 < 7000) -> 409 CONFLICT
    const belowPaidRes = await createAdjustmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/adjustments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          enrollmentId: SEED_ENROLLMENT_DIYA_09,
          invoiceId: invId,
          adjustmentType: 'WAIVER',
          amountPaise: -4000,
          reason: 'Below paid waiver',
        },
      })
    );
    expect(belowPaidRes.status).toBe(409);

    // Late fine with idempotencyKey: 201 create, 200 replay, 409 mismatch
    const adjIdem = `adj-fine-${crypto.randomUUID()}`;
    const fineBody = {
      studentId: SEED_STUDENT_DIYA,
      enrollmentId: SEED_ENROLLMENT_DIYA_09,
      invoiceId: invId,
      adjustmentType: 'LATE_FINE',
      amountPaise: 3000,
      reason: 'Late fee assessment',
      idempotencyKey: adjIdem,
    };
    const fineRes1 = await createAdjustmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/adjustments', { method: 'POST', body: fineBody })
    );
    expect(fineRes1.status).toBe(201);
    const fineId = (await fineRes1.json()).data.id;

    const fineReplayRes = await createAdjustmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/adjustments', { method: 'POST', body: fineBody })
    );
    expect(fineReplayRes.status).toBe(200);
    expect((await fineReplayRes.json()).data.id).toBe(fineId);

    const fineMismatchRes = await createAdjustmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/adjustments', {
        method: 'POST',
        body: { ...fineBody, amountPaise: 3500 },
      })
    );
    expect(fineMismatchRes.status).toBe(409);

    // Pay another 4000 (total paid = 11000, net = 13000), then voiding +3000 fine (net drops to 10000 < 11000) -> 409
    const pay2Res = await createPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/payments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          amountPaidPaise: 4000,
          paymentMethod: 'UPI',
          paymentDate: '2028-08-06',
          allocations: [{ invoiceId: invId, allocatedAmountPaise: 4000 }],
        },
      })
    );
    expect(pay2Res.status).toBe(201);

    const voidConflictRes = await voidAdjustmentRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/adjustments/${fineId}/void`, {
        method: 'POST',
        body: { voidReason: 'Would drop net below paid' },
      }),
      { params: Promise.resolve({ id: fineId }) }
    );
    expect(voidConflictRes.status).toBe(409);

    // Direct SQL trigger enforcement
    await expect(
      dbFinance
        .prepare(
          `INSERT INTO fee_adjustments (
             id, student_id, enrollment_id, invoice_id, adjustment_type,
             amount_paise, reason, approved_by_user_id, created_at
           ) VALUES (?, ?, ?, ?, 'WAIVER', -15000, 'Trigger test net<0', '11000000-0000-4000-8000-000000000001', ?)`
        )
        .bind(crypto.randomUUID(), SEED_STUDENT_DIYA, SEED_ENROLLMENT_DIYA_09, invId, ts)
        .run()
    ).rejects.toThrow('ADJUSTMENT_EXCEEDS_INVOICE_TOTAL');

    await expect(
      dbFinance
        .prepare(
          `INSERT INTO fee_adjustments (
             id, student_id, enrollment_id, invoice_id, adjustment_type,
             amount_paise, reason, approved_by_user_id, created_at
           ) VALUES (?, ?, ?, ?, 'WAIVER', -3000, 'Trigger test net<paid', '11000000-0000-4000-8000-000000000001', ?)`
        )
        .bind(crypto.randomUUID(), SEED_STUDENT_DIYA, SEED_ENROLLMENT_DIYA_09, invId, ts)
        .run()
    ).rejects.toThrow('ADJUSTMENT_BELOW_PAID_AMOUNT');

    // Reversal idempotencyKey: 201 create, 200 replay, 409 mismatch
    const revIdem = `rev-idem-${crypto.randomUUID()}`;
    const revBody = { paymentId: createdPaymentId, reason: 'Cheque dishonoured', idempotencyKey: revIdem };
    const rev1 = await createReversalRoute(
      makeRequest('http://localhost:3000/api/v1/finance/reversals', {
        method: 'POST',
        token: SUPER_ADMIN_TOKEN,
        body: revBody,
      })
    );
    expect(rev1.status).toBe(201);
    const rev2 = await createReversalRoute(
      makeRequest('http://localhost:3000/api/v1/finance/reversals', {
        method: 'POST',
        token: SUPER_ADMIN_TOKEN,
        body: revBody,
      })
    );
    expect(rev2.status).toBe(200);
    const revMismatch = await createReversalRoute(
      makeRequest('http://localhost:3000/api/v1/finance/reversals', {
        method: 'POST',
        token: SUPER_ADMIN_TOKEN,
        body: { ...revBody, reason: 'Changed reason' },
      })
    );
    expect(revMismatch.status).toBe(409);
  });

  it('enforces pre-param 403 fee wall, parent read on student-fee-assignments/[id] without 404 oracle, and >250-stmt bulk generation', async () => {
    // Pre-param 403 fee wall before Zod query parsing
    for (const token of [STUDENT_TOKEN, TEACHER_TOKEN]) {
      const invalidParamRes = await listInvoicesRoute(
        makeRequest('http://localhost:3000/api/v1/finance/invoices?billingMonth=invalid', { token })
      );
      expect(invalidParamRes.status).toBe(403);
    }

    // Create fee assignments for Aarav (linked child of PARENT_TOKEN) and Kabir (unlinked)
    const SEED_ENROLLMENT_KABIR_10 = '1a000000-0000-4000-8000-000000000004';
    const aaravAssignRes = await createAssignmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/student-fee-assignments', {
        method: 'POST',
        body: {
          enrollmentId: SEED_ENROLLMENT_AARAV_10,
          feeComponentId: SEED_COMP_COACHING,
          customAmountPaise: 250000,
          reason: 'Sibling discount',
          effectiveFrom: '2026-04-01',
        },
      })
    );
    expect(aaravAssignRes.status).toBe(201);
    const aaravAssignId = (await aaravAssignRes.json()).data.id;

    const kabirAssignRes = await createAssignmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/student-fee-assignments', {
        method: 'POST',
        body: {
          enrollmentId: SEED_ENROLLMENT_KABIR_10,
          feeComponentId: SEED_COMP_MESS,
          customAmountPaise: 240000,
          reason: 'Merit concession',
          effectiveFrom: '2026-06-01',
        },
      })
    );
    expect(kabirAssignRes.status).toBe(201);
    const kabirAssignId = (await kabirAssignRes.json()).data.id;

    // Linked parent gets 200 (requires auth.workerEnv forwarded to DB_STUDENTS)
    const parentOwnAssignRes = await getStudentFeeAssignmentRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/student-fee-assignments/${aaravAssignId}`, {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ id: aaravAssignId }) }
    );
    expect(parentOwnAssignRes.status).toBe(200);
    expect((await parentOwnAssignRes.json()).data.id).toBe(aaravAssignId);

    // Unlinked child AND non-existent UUID both return uniform 403 (no 404 existence oracle)
    const parentOtherAssignRes = await getStudentFeeAssignmentRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/student-fee-assignments/${kabirAssignId}`, {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ id: kabirAssignId }) }
    );
    expect(parentOtherAssignRes.status).toBe(403);

    const parentMissingAssignRes = await getStudentFeeAssignmentRoute(
      makeRequest(
        'http://localhost:3000/api/v1/finance/student-fee-assignments/99999999-9999-4999-8999-999999999999',
        { token: PARENT_TOKEN }
      ),
      { params: Promise.resolve({ id: '99999999-9999-4999-8999-999999999999' }) }
    );
    expect(parentMissingAssignRes.status).toBe(403);

    // Bulk invoice generation exceeding >250 statements (70 students * 2 components = 280 statements)
    const dbStudents = ctx.dbs[D1_BINDINGS.STUDENTS];
    const ts = '2026-04-02T00:00:00.000Z';
    const studentBatch = [];
    for (let i = 1; i <= 70; i += 1) {
      const sid = `14990000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      const eid = `1a990000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      studentBatch.push(
        dbStudents
          .prepare(
            `INSERT INTO students (
               id, admission_number, full_name, date_of_birth, gender,
               emergency_contact_name, emergency_contact_phone, admission_date, created_at
             ) VALUES (?, ?, ?, '2010-05-01', 'Male', 'Parent', '+919900000001', '2026-04-01', ?)`
          )
          .bind(sid, `BULK-${i}`, `Bulk Student ${i}`, ts),
        dbStudents
          .prepare(
            `INSERT INTO enrollments (
               id, student_id, academic_session_id, class_id, roll_number, enrollment_status, start_date
             ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', '2026-04-01')`
          )
          .bind(eid, sid, SEED_SESSION_2026, SEED_CLASS_11, i)
      );
    }
    await dbStudents.batch(studentBatch);

    await createFeeStructureRoute(
      makeRequest('http://localhost:3000/api/v1/finance/fee-structures', {
        method: 'POST',
        body: {
          academicSessionId: SEED_SESSION_2026,
          classId: SEED_CLASS_11,
          feeComponentId: SEED_COMP_COACHING,
          defaultAmountPaise: 200000,
          effectiveFrom: '2026-04-01',
        },
      })
    );
    await createFeeStructureRoute(
      makeRequest('http://localhost:3000/api/v1/finance/fee-structures', {
        method: 'POST',
        body: {
          academicSessionId: SEED_SESSION_2026,
          classId: SEED_CLASS_11,
          feeComponentId: SEED_COMP_MESS,
          defaultAmountPaise: 100000,
          effectiveFrom: '2026-04-01',
        },
      })
    );

    const bulk1Res = await generateBulkInvoicesRoute(
      makeRequest('http://localhost:3000/api/v1/finance/invoices/generate', {
        method: 'POST',
        body: {
          academicSessionId: SEED_SESSION_2026,
          classId: SEED_CLASS_11,
          billingMonth: 4,
          billingYear: 2028,
          invoiceType: 'COMBINED',
          dueDate: '2028-04-10',
        },
      })
    );
    expect(bulk1Res.status).toBe(201);
    const bulk1Data = (await bulk1Res.json()).data;
    expect(bulk1Data.generatedCount).toBe(70);
    expect(bulk1Data.skippedCount).toBe(0);

    // Repeat bulk run skips all 70 without 409
    const bulk2Res = await generateBulkInvoicesRoute(
      makeRequest('http://localhost:3000/api/v1/finance/invoices/generate', {
        method: 'POST',
        body: {
          academicSessionId: SEED_SESSION_2026,
          classId: SEED_CLASS_11,
          billingMonth: 4,
          billingYear: 2028,
          invoiceType: 'COMBINED',
          dueDate: '2028-04-10',
        },
      })
    );
    expect(bulk2Res.status).toBe(200);
    expect((await bulk2Res.json()).data).toMatchObject({ generatedCount: 0, skippedCount: 70 });
  });

  it('covers Phase 1+2 fixes: allocation DTO, idempotency replay after later allocation, double-billing guard, feeComponentId check, enrichments, unified ledger, late receipt, and >80 json_each pagination', async () => {
    const dbFinance = ctx.dbs[D1_BINDINGS.FINANCE];
    const ts = '2026-12-06T00:00:00.000Z';

    // 1. Create two invoices for Diya (2029-01 and 2029-02) with COACHING item only
    const inv1Res = await generateInvoiceRoute(
      makeRequest('http://localhost:3000/api/v1/finance/invoices', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          enrollmentId: SEED_ENROLLMENT_DIYA_09,
          billingMonth: 1,
          billingYear: 2029,
          invoiceType: 'SEPARATE_COACHING',
          dueDate: '2029-01-10',
          items: [{ feeComponentId: SEED_COMP_COACHING, description: 'Tuition', amountPaise: 10000 }],
        },
      })
    );
    expect(inv1Res.status).toBe(201);
    const inv1 = (await inv1Res.json()).data;

    // Double-billing COMBINED in same month/year as SEPARATE_COACHING -> 409 CONFLICT
    const dupCombinedRes = await generateInvoiceRoute(
      makeRequest('http://localhost:3000/api/v1/finance/invoices', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          enrollmentId: SEED_ENROLLMENT_DIYA_09,
          billingMonth: 1,
          billingYear: 2029,
          invoiceType: 'COMBINED',
          dueDate: '2029-01-10',
          items: [{ feeComponentId: SEED_COMP_COACHING, description: 'Tuition', amountPaise: 10000 }],
        },
      })
    );
    expect(dupCombinedRes.status).toBe(409);

    const inv2Res = await generateInvoiceRoute(
      makeRequest('http://localhost:3000/api/v1/finance/invoices', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          enrollmentId: SEED_ENROLLMENT_DIYA_09,
          billingMonth: 2,
          billingYear: 2029,
          invoiceType: 'COMBINED',
          dueDate: '2029-02-10',
          items: [{ feeComponentId: SEED_COMP_COACHING, description: 'Tuition', amountPaise: 10000 }],
        },
      })
    );
    expect(inv2Res.status).toBe(201);
    const inv2 = (await inv2Res.json()).data;

    // 2. Bulk generation reports unmatchedStudentIds and skipped conflicting invoice types
    const bulkMixedRes = await generateBulkInvoicesRoute(
      makeRequest('http://localhost:3000/api/v1/finance/invoices/generate', {
        method: 'POST',
        body: {
          academicSessionId: SEED_SESSION_2026,
          classId: SEED_CLASS_11,
          billingMonth: 4,
          billingYear: 2028,
          invoiceType: 'SEPARATE_COACHING',
          dueDate: '2028-04-10',
          studentIds: ['14990000-0000-4000-8000-000000000001', SEED_STUDENT_DIYA],
        },
      })
    );
    expect(bulkMixedRes.status).toBe(200);
    const bulkMixed = (await bulkMixedRes.json()).data;
    expect(bulkMixed.generatedCount).toBe(0);
    expect(bulkMixed.skippedCount).toBe(1);
    expect(bulkMixed.unmatchedStudentIds).toContain(SEED_STUDENT_DIYA);
    expect(bulkMixed.skipped[0]?.reason).toBe('CONFLICTING_INVOICE_TYPE');

    // 3. Invalid feeComponentId not on target invoice -> 400 VALIDATION_ERROR
    const badCompAdjRes = await createAdjustmentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/adjustments', {
        method: 'POST',
        body: {
          studentId: SEED_STUDENT_DIYA,
          enrollmentId: SEED_ENROLLMENT_DIYA_09,
          invoiceId: inv1.id,
          feeComponentId: SEED_COMP_MESS,
          adjustmentType: 'WAIVER',
          amountPaise: -500,
          reason: 'Wrong component on coaching invoice',
        },
      })
    );
    expect(badCompAdjRes.status).toBe(400);

    // 4. Payment without receipt + partial allocation, then manual allocation, then replay original key (no false 409)
    const payIdem = `pay-replay-${crypto.randomUUID()}`;
    const payBody = {
      studentId: SEED_STUDENT_DIYA,
      amountPaidPaise: 9000,
      paymentMethod: 'CASH',
      paymentDate: '2029-01-05',
      issueReceipt: false,
      allocations: [{ invoiceId: inv1.id, allocatedAmountPaise: 5000 }],
      idempotencyKey: payIdem,
    };
    const payRes = await createPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/payments', { method: 'POST', body: payBody })
    );
    expect(payRes.status).toBe(201);
    const payment = (await payRes.json()).data.payment;
    expect(payment.receipt).toBeNull();

    // Manual allocation returns Allocation DTO (not bare Invoice)
    const allocRes = await createAllocationRoute(
      makeRequest('http://localhost:3000/api/v1/finance/allocations', {
        method: 'POST',
        body: { paymentId: payment.id, invoiceId: inv2.id, allocatedAmountPaise: 4000 },
      })
    );
    expect(allocRes.status).toBe(201);
    const alloc = (await allocRes.json()).data;
    expect(alloc.paymentId).toBe(payment.id);
    expect(alloc.invoiceId).toBe(inv2.id);
    expect(alloc.allocatedAmountPaise).toBe(4000);
    expect(alloc.invoice?.id).toBe(inv2.id);

    // Replay original payment idempotencyKey -> 200 idempotentReplay: true (NO false 409!)
    const replayRes = await createPaymentRoute(
      makeRequest('http://localhost:3000/api/v1/finance/payments', { method: 'POST', body: payBody })
    );
    expect(replayRes.status).toBe(200);
    const replayData = (await replayRes.json()).data;
    expect(replayData.idempotentReplay).toBe(true);
    expect(replayData.payment.id).toBe(payment.id);

    // 5. Late receipt issuance endpoint (201 create, 200 replay, 403 for non-admin)
    const deniedRec = await issuePaymentReceiptRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/payments/${payment.id}/receipt`, {
        method: 'POST',
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ id: payment.id }) }
    );
    expect(deniedRec.status).toBe(403);

    const rec1 = await issuePaymentReceiptRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/payments/${payment.id}/receipt`, {
        method: 'POST',
        token: ADMIN_TOKEN,
      }),
      { params: Promise.resolve({ id: payment.id }) }
    );
    expect(rec1.status).toBe(201);
    const rec1Data = (await rec1.json()).data;
    expect(rec1Data.receiptNumber).toBeTruthy();

    const rec2 = await issuePaymentReceiptRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/payments/${payment.id}/receipt`, {
        method: 'POST',
        token: ADMIN_TOKEN,
      }),
      { params: Promise.resolve({ id: payment.id }) }
    );
    expect(rec2.status).toBe(200);
    expect((await rec2.json()).data.id).toBe(rec1Data.id);

    // 6. List enrichments & meta totals
    const invListRes = await listInvoicesRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/invoices?studentId=${SEED_STUDENT_DIYA}`, {
        token: ADMIN_TOKEN,
      })
    );
    expect(invListRes.status).toBe(200);
    const invListJson = await invListRes.json();
    expect(typeof invListJson.meta.totalOutstandingPaise).toBe('number');
    expect(invListJson.data[0].studentName).toBeTruthy();
    expect(invListJson.data[0].admissionNumber).toBeTruthy();
    expect(typeof invListJson.data[0].adjustmentsPaise).toBe('number');
    expect(typeof invListJson.data[0].isOverdue).toBe('boolean');

    const payListRes = await listPaymentsRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/payments?studentId=${SEED_STUDENT_DIYA}`, {
        token: ADMIN_TOKEN,
      })
    );
    expect(payListRes.status).toBe(200);
    const payListJson = await payListRes.json();
    expect(typeof payListJson.meta.totalCollectedPaise).toBe('number');
    const matchedPay = payListJson.data.find((p) => p.id === payment.id);
    expect(matchedPay.studentName).toBeTruthy();
    expect(matchedPay.allocatedTotalPaise).toBe(9000);
    expect(matchedPay.unallocatedPaise).toBe(0);

    // 7. Single-call invoice detail returns items, allocations, adjustments; parent-safe DTO strips internals
    const invDetailAdmin = await getInvoiceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/invoices/${inv1.id}`, { token: ADMIN_TOKEN }),
      { params: Promise.resolve({ id: inv1.id }) }
    );
    expect(invDetailAdmin.status).toBe(200);
    const invDetailData = (await invDetailAdmin.json()).data;
    expect(Array.isArray(invDetailData.items)).toBe(true);
    expect(Array.isArray(invDetailData.allocations)).toBe(true);
    expect(Array.isArray(invDetailData.adjustments)).toBe(true);
    expect(invDetailData.allocations.some((a) => a.paymentId === payment.id)).toBe(true);

    // Parent can read unified ledger for Aarav (linked) and receives stripped DTOs; Student/Teacher get 403
    const aaravDetailParent = await getInvoiceRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/invoices/${SEED_INVOICE_AARAV}`, { token: PARENT_TOKEN }),
      { params: Promise.resolve({ id: SEED_INVOICE_AARAV }) }
    );
    expect(aaravDetailParent.status).toBe(200);
    const aaravDetail = (await aaravDetailParent.json()).data;
    for (const adj of aaravDetail.adjustments || []) {
      expect(adj.approvedByUserId).toBeUndefined();
      expect(adj.requestId).toBeUndefined();
    }

    const ledgerParentRes = await getStudentLedgerRoute(
      makeRequest(`http://localhost:3000/api/v1/finance/students/${SEED_STUDENT_AARAV}/ledger`, {
        token: PARENT_TOKEN,
      }),
      { params: Promise.resolve({ studentId: SEED_STUDENT_AARAV }) }
    );
    expect(ledgerParentRes.status).toBe(200);
    const ledgerData = (await ledgerParentRes.json()).data;
    expect(ledgerData.balance).toBeTruthy();
    expect(Array.isArray(ledgerData.invoices)).toBe(true);
    expect(Array.isArray(ledgerData.payments)).toBe(true);
    expect(Array.isArray(ledgerData.adjustments)).toBe(true);

    for (const token of [STUDENT_TOKEN, TEACHER_TOKEN]) {
      const deniedLedger = await getStudentLedgerRoute(
        makeRequest(`http://localhost:3000/api/v1/finance/students/${SEED_STUDENT_AARAV}/ledger`, { token }),
        { params: Promise.resolve({ studentId: SEED_STUDENT_AARAV }) }
      );
      expect(deniedLedger.status).toBe(403);
    }

    // 8. Reversals list hydrates studentName, receiptNumber, paymentMethod, paymentDate, reversedByLabel
    const revRes = await createReversalRoute(
      makeRequest('http://localhost:3000/api/v1/finance/reversals', {
        method: 'POST',
        token: SUPER_ADMIN_TOKEN,
        body: { paymentId: payment.id, reason: 'Phase 1+2 hydration check' },
      })
    );
    expect(revRes.status).toBe(201);
    const revListJson = await (
      await listReversalsRoute(makeRequest('http://localhost:3000/api/v1/finance/reversals?pageSize=25', { token: ADMIN_TOKEN }))
    ).json();
    const matchedRev = revListJson.data.find((r) => r.paymentId === payment.id);
    expect(matchedRev.studentName).toBeTruthy();
    expect(matchedRev.receiptNumber).toBe(rec1Data.receiptNumber);
    expect(matchedRev.paymentMethod).toBe('CASH');
    expect(matchedRev.paymentDate).toBe('2029-01-05');
    expect(matchedRev.reversedByLabel).toBeTruthy();

    // 9. >80 enrollmentIds SQL json_each pagination path
    const manyEnrollmentIds = Array.from({ length: 85 }, (_, idx) =>
      `1a990000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`
    );
    const paged = await listInvoicesPaginated(dbFinance, {
      enrollmentIds: manyEnrollmentIds,
      limit: 10,
      offset: 10,
    });
    expect(paged.total).toBe(70);
    expect(paged.invoices.length).toBe(10);
    expect(paged.totalOutstandingPaise).toBeGreaterThan(0);

    // Silence unused ts lint if needed
    expect(ts).toBeTruthy();
  });
});
