import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D1_BINDINGS, getStorage } from '@/lib/cloudflare/bindings';
import { deriveInvoiceStatus } from '@/lib/money/format';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

let ctx;
let dbIdentity;
let dbStudents;
let dbAcademics;
let dbFinance;
let storage;

describe('Cloudflare D1 migrations, foreign keys, synthetic seed, and atomic batch', () => {
  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: true });
    dbIdentity = ctx.dbs[D1_BINDINGS.IDENTITY];
    dbStudents = ctx.dbs[D1_BINDINGS.STUDENTS];
    dbAcademics = ctx.dbs[D1_BINDINGS.ACADEMICS];
    dbFinance = ctx.dbs[D1_BINDINGS.FINANCE];
    storage = getStorage(ctx.env);
  }, 60000);

  afterAll(async () => {
    if (ctx) {
      await ctx.cleanup();
    }
  });

  it('applies 8-D1 migrations cleanly with all domain tables and seeded data', async () => {
    const migrationRows = await dbIdentity
      .prepare('SELECT name FROM d1_migrations ORDER BY name ASC')
      .all();
    const migrationNames = (migrationRows?.results ?? []).map((r) => r.name);
    expect(migrationNames).toContain('0001_init.sql');
    expect(migrationNames).toContain('0002_session_active_role.sql');
    expect(migrationNames).toContain('0003_institute_settings.sql');

    const rolesCount = await dbIdentity.prepare('SELECT COUNT(*) AS count FROM roles').first();
    expect(rolesCount?.count).toBe(5);

    const activeSession = await dbAcademics
      .prepare('SELECT name FROM academic_sessions WHERE is_active = ?')
      .bind(1)
      .first();
    expect(activeSession?.name).toBe('2026-2027');

    const healthCheck = await dbIdentity.prepare('SELECT 1 AS ok').first();
    expect(healthCheck?.ok).toBe(1);
  });

  it('enforces PRAGMA foreign_keys = ON and ON DELETE RESTRICT on historical records', async () => {
    const fkPragma = await dbStudents.prepare('PRAGMA foreign_keys').first();
    expect(fkPragma?.foreign_keys).toBe(1);

    await expect(
      dbStudents
        .prepare(
          'INSERT INTO enrollments (id, student_id, academic_session_id, class_id, roll_number, enrollment_status, start_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(
          '99000000-0000-4000-8000-000000000001',
          '00000000-0000-4000-8000-999999999999',
          '16000000-0000-4000-8000-000000000002',
          '17000000-0000-4000-8000-000000000002',
          '10A-99',
          'ACTIVE',
          '2026-04-01',
          '2026-11-24T00:00:00.000Z'
        )
        .run()
    ).rejects.toThrow(/FOREIGN KEY constraint failed/i);

    await expect(
      dbStudents
        .prepare('DELETE FROM students WHERE id = ?')
        .bind('14000000-0000-4000-8000-000000000001')
        .run()
    ).rejects.toThrow(/FOREIGN KEY constraint failed/i);
  });

  it('prevents duplicate monthly invoices via UNIQUE constraint', async () => {
    await expect(
      dbFinance
        .prepare(
          'INSERT INTO invoices (id, invoice_number, student_id, enrollment_id, billing_month, billing_year, invoice_type, total_amount_paise, due_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(
          '99000000-0000-4000-8000-000000000002',
          'INV-202611-9999',
          '14000000-0000-4000-8000-000000000001',
          '1a000000-0000-4000-8000-000000000002',
          11,
          2026,
          'COMBINED',
          360000,
          '2026-11-10',
          'UNPAID',
          '2026-11-24T00:00:00.000Z'
        )
        .run()
    ).rejects.toThrow(/UNIQUE constraint failed/i);
  });

  it('commits multi-statement payment + allocation + receipt + invoice status atomically via DB_FINANCE.batch()', async () => {
    const diyaInvoiceId = '2b000000-0000-4000-8000-000000000003';
    const diyaStudentId = '14000000-0000-4000-8000-000000000002';
    const paymentId = '9d000000-0000-4000-8000-000000000001';
    const allocationId = '9e000000-0000-4000-8000-000000000001';
    const receiptId = '9f000000-0000-4000-8000-000000000001';
    const nextStatus = deriveInvoiceStatus(310000, 310000);

    const results = await dbFinance.batch([
      dbFinance
        .prepare(
          'INSERT INTO payments (id, student_id, amount_paid_paise, payment_method, transaction_reference, payment_date, notes, recorded_by_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(
          paymentId,
          diyaStudentId,
          310000,
          'UPI',
          'UPI/20261124/888111',
          '2026-11-24',
          'Full payment settlement test',
          '11000000-0000-4000-8000-000000000002',
          '2026-11-24T10:00:00.000Z'
        ),
      dbFinance
        .prepare(
          'INSERT INTO payment_allocations (id, payment_id, invoice_id, allocated_amount_paise, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .bind(allocationId, paymentId, diyaInvoiceId, 310000, '2026-11-24T10:00:00.000Z'),
      dbFinance
        .prepare(
          'INSERT INTO receipts (id, receipt_number, payment_id, issued_date, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .bind(
          receiptId,
          'REC-202611-9001',
          paymentId,
          '2026-11-24',
          '2026-11-24T10:00:00.000Z'
        ),
      dbFinance.prepare('UPDATE invoices SET status = ? WHERE id = ?').bind(nextStatus, diyaInvoiceId),
    ]);

    expect(results).toHaveLength(4);
    expect(results.every((entry) => entry.success)).toBe(true);

    const updatedInvoice = await dbFinance
      .prepare('SELECT status FROM invoices WHERE id = ?')
      .bind(diyaInvoiceId)
      .first();
    expect(updatedInvoice?.status).toBe('PAID');

    const receipt = await dbFinance
      .prepare('SELECT receipt_number FROM receipts WHERE id = ?')
      .bind(receiptId)
      .first();
    expect(receipt?.receipt_number).toBe('REC-202611-9001');
  });

  it('rolls back the entire DB_FINANCE.batch() transaction when a downstream constraint fails', async () => {
    const kabirInvoiceId = '2b000000-0000-4000-8000-000000000002';
    const kabirStudentId = '14000000-0000-4000-8000-000000000003';
    const failedPaymentId = '9d000000-0000-4000-8000-000000000099';
    const failedAllocationId = '9e000000-0000-4000-8000-000000000099';
    const failedReceiptId = '9f000000-0000-4000-8000-000000000099';

    // Statement 3 intentionally collides with existing receipt_number 'REC-202611-0001'.
    await expect(
      dbFinance.batch([
        dbFinance
          .prepare(
            'INSERT INTO payments (id, student_id, amount_paid_paise, payment_method, transaction_reference, payment_date, notes, recorded_by_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .bind(
            failedPaymentId,
            kabirStudentId,
            160000,
            'CASH',
            null,
            '2026-11-24',
            'Should roll back',
            '11000000-0000-4000-8000-000000000002',
            '2026-11-24T10:05:00.000Z'
          ),
        dbFinance
          .prepare(
            'INSERT INTO payment_allocations (id, payment_id, invoice_id, allocated_amount_paise, created_at) VALUES (?, ?, ?, ?, ?)'
          )
          .bind(
            failedAllocationId,
            failedPaymentId,
            kabirInvoiceId,
            160000,
            '2026-11-24T10:05:00.000Z'
          ),
        dbFinance
          .prepare(
            'INSERT INTO receipts (id, receipt_number, payment_id, issued_date, created_at) VALUES (?, ?, ?, ?, ?)'
          )
          .bind(
            failedReceiptId,
            'REC-202611-0001',
            failedPaymentId,
            '2026-11-24',
            '2026-11-24T10:05:00.000Z'
          ),
        dbFinance.prepare('UPDATE invoices SET status = ? WHERE id = ?').bind('PAID', kabirInvoiceId),
      ])
    ).rejects.toThrow(/UNIQUE constraint failed/i);

    const paymentCheck = await dbFinance
      .prepare('SELECT id FROM payments WHERE id = ?')
      .bind(failedPaymentId)
      .first();
    expect(paymentCheck).toBeNull();

    const allocationCheck = await dbFinance
      .prepare('SELECT id FROM payment_allocations WHERE id = ?')
      .bind(failedAllocationId)
      .first();
    expect(allocationCheck).toBeNull();

    const receiptCheck = await dbFinance
      .prepare('SELECT id FROM receipts WHERE id = ?')
      .bind(failedReceiptId)
      .first();
    expect(receiptCheck).toBeNull();

    const kabirInvoice = await dbFinance
      .prepare('SELECT status FROM invoices WHERE id = ?')
      .bind(kabirInvoiceId)
      .first();
    expect(kabirInvoice?.status).toBe('PARTIALLY_PAID');
  });

  it('provides request-scoped R2 storage binding (env.STORAGE)', async () => {
    const key = 'phase1-smoke/test.txt';
    const payload = new TextEncoder().encode('sms-r2-ok');
    await storage.put(key, payload, {
      httpMetadata: { contentType: 'text/plain' },
    });
    const obj = await storage.get(key);
    expect(obj).not.toBeNull();
    expect(await obj.text()).toBe('sms-r2-ok');
  });
});
