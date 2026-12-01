import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as getDashboard } from '@/app/api/v1/reports/dashboard/route';
import { GET as getTeacherRoster } from '@/app/api/v1/teachers/me/classes/[classId]/roster/route';
import { GET as listDailyRegisters } from '@/app/api/v1/attendance/daily/registers/route';
import { GET as listPeriodRegisters } from '@/app/api/v1/attendance/period/registers/route';
import { hashSessionToken } from '@/lib/auth/crypto';
import * as bindings from '@/lib/cloudflare/bindings';
import { dashboardReportService } from '@/modules/reports/reports.service';
import { createMultiD1Proxy } from '../helpers/multi-d1-proxy';

const ACTIVE_SESSION = '16000000-0000-4000-8000-000000000002';
const PRIOR_SESSION = '16000000-0000-4000-8000-000000000001';
const CLASS_10 = '17000000-0000-4000-8000-000000000002';
const MATH = '18000000-0000-4000-8000-000000000001';
const STAMP = '2026-11-24T00:00:00.000Z';
const SERIES = 'WITH RECURSIVE sample(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM sample WHERE n < 105)';
const ADMIN_TOKEN = 'dashboard-report-admin-fixture';
const TEACHER_TOKEN = 'dashboard-report-teacher-fixture';

function request(path, token) {
  return new Request(`http://localhost:3000/api/v1/${path}`, {
    headers: token ? { cookie: `sms_session=${token}` } : {},
  });
}

describe('Complete dashboard totals and teacher roster pagination', () => {
  let ctx;
  let env;

  beforeAll(async () => {
    ctx = await createMultiD1Proxy({ applyMigrations: true, applySeeds: true });
    env = { ...ctx.env, SESSION_SECRET: 'dashboard_integration_fixture_secret', ENVIRONMENT: 'test' };
    vi.spyOn(bindings, 'resolveWorkerEnv').mockResolvedValue(env);
    await env.DB_IDENTITY.batch(await Promise.all([
      ['11000000-0000-4000-8000-000000000002', 'COACHING_ADMIN', ADMIN_TOKEN],
      ['11000000-0000-4000-8000-000000000004', 'TEACHER', TEACHER_TOKEN],
    ].map(async ([user, role, token]) => env.DB_IDENTITY.prepare(
      `INSERT INTO sessions (id, user_id, active_role, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(crypto.randomUUID(), user, role, await hashSessionToken(token),
      new Date(Date.now() + 3600_000).toISOString(), STAMP))));
  }, 120_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await ctx?.cleanup();
  });

  it('aggregates more than one page of records and keeps academic sessions and fees correctly scoped', async () => {
    const nowDate = new Date('2026-11-30T19:00:00Z');
    const before = await dashboardReportService(env, { nowDate });

    await env.DB_STUDENTS.batch([
      env.DB_STUDENTS.prepare(
        `${SERIES}
         INSERT INTO students (id, admission_number, full_name, date_of_birth, gender,
           emergency_contact_name, emergency_contact_phone, admission_date, created_at)
         SELECT 'dash-student-' || n, 'DASH-' || n, 'Fixture student ' || n, '2010-01-01',
           'Other', 'Fixture contact', '+99000000001', '2026-04-01', ? FROM sample`
      ).bind(STAMP),
      env.DB_STUDENTS.prepare(
        `${SERIES}
         INSERT INTO enrollments (id, student_id, academic_session_id, class_id, roll_number, start_date)
         SELECT 'dash-enrollment-' || n, 'dash-student-' || n, ?, ?, n + 100, '2026-04-01' FROM sample`
      ).bind(ACTIVE_SESSION, CLASS_10),
      env.DB_STUDENTS.prepare(
        `INSERT INTO enrollments (id, student_id, academic_session_id, class_id, start_date)
         VALUES ('dash-old-enrollment', 'dash-student-1', ?, ?, '2025-04-01')`
      ).bind(PRIOR_SESSION, CLASS_10),
    ]);
    await env.DB_ATTENDANCE.batch([
      env.DB_ATTENDANCE.prepare(
        `INSERT INTO attendance_days (id, academic_session_id, class_id, attendance_date, created_at)
         VALUES ('dash-current-day', ?, ?, '2026-11-24', ?),
                ('dash-old-day', ?, ?, '2025-11-24', ?)`
      ).bind(ACTIVE_SESSION, CLASS_10, STAMP, PRIOR_SESSION, CLASS_10, STAMP),
      env.DB_ATTENDANCE.prepare(
        `${SERIES}
         INSERT INTO daily_attendance_records (id, attendance_day_id, enrollment_id, status, created_at)
         SELECT 'dash-mark-' || n, 'dash-current-day', 'dash-enrollment-' || n, 'ABSENT', ? FROM sample`
      ).bind(STAMP),
      env.DB_ATTENDANCE.prepare(
        `INSERT INTO daily_attendance_records (id, attendance_day_id, enrollment_id, status, created_at)
         VALUES ('dash-old-mark', 'dash-old-day', 'dash-old-enrollment', 'PRESENT', ?)`
      ).bind(STAMP),
    ]);
    await env.DB_FINANCE.batch([
      env.DB_FINANCE.prepare(
        `${SERIES}
         INSERT INTO invoices (id, invoice_number, student_id, enrollment_id, billing_month, billing_year,
           invoice_type, total_amount_paise, due_date, created_at)
         SELECT 'dash-invoice-' || n, 'DASH-INVOICE-' || n, 'dash-student-' || n, 'dash-enrollment-' || n,
           11, 2026, 'COMBINED', 1000, '2026-11-25', ? FROM sample`
      ).bind(STAMP),
      env.DB_FINANCE.prepare(
        `INSERT INTO fee_adjustments (id, student_id, enrollment_id, invoice_id, adjustment_type,
           amount_paise, reason, approved_by_user_id, created_at)
         VALUES ('dash-waiver', 'dash-student-1', 'dash-enrollment-1', 'dash-invoice-1',
           'WAIVER', -2000, 'Fixture waiver', 'fixture-admin', ?)`
      ).bind(STAMP),
      env.DB_FINANCE.prepare(
        `${SERIES}
         INSERT INTO payments (id, student_id, amount_paid_paise, payment_method, payment_date, created_at)
         SELECT 'dash-payment-' || n, 'dash-student-' || n, 50, 'CASH', '2026-11-24', ? FROM sample`
      ).bind(STAMP),
      env.DB_FINANCE.prepare(
        `INSERT INTO payments (id, student_id, amount_paid_paise, payment_method, payment_date, created_at, status)
         VALUES ('dash-unallocated', 'dash-student-1', 3500, 'CASH', '2026-11-24', ?, 'POSTED'),
                ('dash-reversed', 'dash-student-1', 9900, 'CASH', '2026-11-24', ?, 'REVERSED')`
      ).bind(STAMP, STAMP),
    ]);

    const after = await dashboardReportService(env, { nowDate });
    expect(after.academicSession.id).toBe(ACTIVE_SESSION);
    expect(after.attendance).toEqual({ PRESENT: 1, ABSENT: 105, LATE: 1, LEAVE: 0 });
    expect(after.classStrength.find((row) => row.id === CLASS_10).ACTIVE).toBe(107);
    expect(after.finance).toMatchObject({
      netBilledPaise: before.finance.netBilledPaise + 104000,
      outstandingPaise: before.finance.outstandingPaise + 104000,
      overdueCount: before.finance.overdueCount + 104,
      postedPaymentCount: before.finance.postedPaymentCount + 106,
      collectedPaise: before.finance.collectedPaise + 8750,
      appliedPaise: before.finance.appliedPaise,
    });
    expect(after.collection).toMatchObject({ fromDate: '2026-07-01', throughDate: '2026-12-01' });
    const november = after.collection.months.find(({ month }) => month === '2026-11');
    expect(november.amountPaise).toBe(before.collection.months.find(({ month }) => month === '2026-11').amountPaise + 8750);

    expect((await getDashboard(request('reports/dashboard'))).status).toBe(401);
    expect((await getDashboard(request('reports/dashboard', TEACHER_TOKEN))).status).toBe(403);
    expect((await getDashboard(request('reports/dashboard', ADMIN_TOKEN))).status).toBe(200);

    const roster = await getTeacherRoster(
      request(`teachers/me/classes/${CLASS_10}/roster?academicSessionId=${ACTIVE_SESSION}&page=3&pageSize=50`, TEACHER_TOKEN),
      { params: Promise.resolve({ classId: CLASS_10 }) }
    );
    expect(roster.status).toBe(200);
    const { data, pagination } = await roster.json();
    expect(pagination.total).toBe(107);
    expect(data).toHaveLength(7);

    const scope = `academicSessionId=${ACTIVE_SESSION}&classId=${CLASS_10}&attendanceDate=2026-11-23&pageSize=1`;
    expect((await listDailyRegisters(request(`attendance/daily/registers?${scope}`, TEACHER_TOKEN))).status).toBe(403);
    const period = await listPeriodRegisters(
      request(`attendance/period/registers?${scope}&subjectId=${MATH}&periodNumber=1`, TEACHER_TOKEN)
    );
    expect(period.status).toBe(200);
    expect((await period.json()).data).toHaveLength(1);
  });
});
