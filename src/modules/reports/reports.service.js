import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { todayIsoDate } from '@/lib/dates/format';
import { listAcademicSessionsPaginated, listClassLabels } from '@/modules/academics/academics.repository';
import { getDailyAttendanceStatusTotals } from '@/modules/attendance/attendance.repository';
import { getFinanceDashboardTotals } from '@/modules/finance/finance.repository';
import { getClassStrengthBySession } from '@/modules/students/students.repository';
import { getAttendanceSummaryService } from '@/modules/attendance/attendance.service';
import { listInvoicesService, listPaymentsService } from '@/modules/finance/finance.service';
import { listExaminationsService } from '@/modules/performance/performance.service';
import { listStudentsService } from '@/modules/students/students.service';

export const STUDENTS_REPORT_COLUMNS = [
  'id',
  'userId',
  'admissionNumber',
  'fullName',
  'dateOfBirth',
  'gender',
  'bloodGroup',
  'photoFileId',
  'contactPhone',
  'residentialAddress',
  'emergencyContactName',
  'emergencyContactPhone',
  'lifecycleStatus',
  'admissionDate',
  'classId',
  'rollNumber',
  'createdAt',
  'updatedAt',
];

export const ATTENDANCE_REPORT_COLUMNS = [
  'enrollmentId',
  'totalRecords',
  'presentCount',
  'absentCount',
  'lateCount',
  'leaveCount',
  'attendancePercentage',
];

export const EXAMINATIONS_REPORT_COLUMNS = [
  'id',
  'academicSessionId',
  'name',
  'examType',
  'startDate',
  'endDate',
  'isPublished',
  'createdAt',
];

export const OUTSTANDING_FEES_REPORT_COLUMNS = [
  'id',
  'invoiceNumber',
  'studentId',
  'enrollmentId',
  'billingMonth',
  'billingYear',
  'invoiceType',
  'totalAmountPaise',
  'paidPaise',
  'adjustmentsPaise',
  'netPayablePaise',
  'outstandingPaise',
  'dueDate',
  'status',
  'isOverdue',
  'createdAt',
];

export const FEE_COLLECTION_REPORT_COLUMNS = [
  'id',
  'studentId',
  'amountPaidPaise',
  'paymentMethod',
  'transactionReference',
  'status',
  'paymentDate',
  'createdAt',
];

/**
 * Read-only reporting services. Each report composes an existing domain service with an
 * explicit `page` and row `limit` so both paginated JSON and bounded CSV exports share one
 * code path. No SQL lives here outside active-session lookup; domain repositories remain
 * the single source of queries.
 */

/**
 * @param {Record<string, unknown>} workerEnv
 * @param {{ page?: number, limit: number, search?: string, lifecycleStatus?: string, classId?: string, academicSessionId?: string, rollNumber?: string }} query
 */
export async function studentsReportService(workerEnv, query) {
  const db = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  const { students, total } = await listStudentsService(db, {
    page: query.page ?? 1,
    pageSize: query.limit,
    search: query.search,
    lifecycleStatus: query.lifecycleStatus,
    classId: query.classId,
    academicSessionId: query.academicSessionId,
    rollNumber: query.rollNumber,
  });
  return { rows: students, total, columns: STUDENTS_REPORT_COLUMNS };
}

/**
 * @param {Record<string, unknown>} workerEnv
 * @param {{ page?: number, limit: number, academicSessionId?: string, classId?: string, subjectId?: string, registerType?: string, fromDate?: string, toDate?: string }} query
 */
export async function attendanceReportService(workerEnv, query) {
  const registerType = query.registerType || 'DAILY';
  let academicSessionId = query.academicSessionId;

  if (!academicSessionId) {
    const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);
    const activeSession = await dbAcademics
      .prepare('SELECT id FROM academic_sessions WHERE is_active = 1 LIMIT 1')
      .first();
    academicSessionId = activeSession?.id;
  }

  if (!academicSessionId) {
    return { rows: [], total: 0, columns: ATTENDANCE_REPORT_COLUMNS };
  }

  const db = getDomainDb(workerEnv, D1_BINDINGS.ATTENDANCE);
  const { summaries, total } = await getAttendanceSummaryService(db, {
    page: query.page ?? 1,
    pageSize: query.limit,
    academicSessionId,
    classId: query.classId,
    subjectId: query.subjectId,
    registerType,
    fromDate: query.fromDate,
    toDate: query.toDate,
  });
  return { rows: summaries, total, columns: ATTENDANCE_REPORT_COLUMNS };
}

/**
 * @param {Record<string, unknown>} workerEnv
 * @param {{ page?: number, limit: number, academicSessionId?: string, examType?: string, isPublished?: boolean }} query
 */
export async function examinationsReportService(workerEnv, query) {
  const db = getDomainDb(workerEnv, D1_BINDINGS.PERFORMANCE);
  const { examinations, total } = await listExaminationsService(db, {
    page: query.page ?? 1,
    pageSize: query.limit,
    academicSessionId: query.academicSessionId,
    examType: query.examType,
    isPublished: query.isPublished,
  });
  return { rows: examinations, total, columns: EXAMINATIONS_REPORT_COLUMNS };
}

/**
 * Outstanding/aged invoices report. Defaults to `outstandingPaise > 0` unless `status` is explicitly passed.
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {{ page?: number, limit: number, studentId?: string, enrollmentId?: string, classId?: string, overdue?: boolean, status?: string, billingYear?: number, billingMonth?: number }} query
 */
export async function outstandingFeesReportService(workerEnv, query) {
  const db = getDomainDb(workerEnv, D1_BINDINGS.FINANCE);
  const { invoices, total, totalOutstandingPaise } = await listInvoicesService(
    db,
    {
      page: query.page ?? 1,
      pageSize: query.limit,
      studentId: query.studentId,
      enrollmentId: query.enrollmentId,
      academicSessionId: query.academicSessionId,
      classId: query.classId,
      overdue: query.overdue,
      status: query.status,
      onlyOutstanding: !query.status,
      billingYear: query.billingYear,
      billingMonth: query.billingMonth,
    },
    workerEnv
  );
  return {
    rows: invoices,
    total,
    summary: { totalOutstandingPaise: totalOutstandingPaise ?? 0 },
    columns: OUTSTANDING_FEES_REPORT_COLUMNS,
  };
}

/**
 * Fee collection (payments) report with date range, payment method, and total `POSTED` sum.
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {{ page?: number, limit: number, studentId?: string, status?: string, paymentMethod?: string, fromDate?: string, toDate?: string }} query
 */
export async function feeCollectionReportService(workerEnv, query) {
  const db = getDomainDb(workerEnv, D1_BINDINGS.FINANCE);
  const { payments, total, totalCollectedPaise } = await listPaymentsService(db, {
    page: query.page ?? 1,
    pageSize: query.limit,
    studentId: query.studentId,
    status: query.status,
    paymentMethod: query.paymentMethod,
    fromDate: query.fromDate,
    toDate: query.toDate,
  });
  return {
    rows: payments,
    total,
    summary: { totalCollectedPaise: totalCollectedPaise ?? 0 },
    columns: FEE_COLLECTION_REPORT_COLUMNS,
  };
}

const DASHBOARD_CACHE_KEY = 'https://sms-internal-cache.invalid/dashboard-summary/v1';
const DASHBOARD_CACHE_TTL_SECONDS = 30;

/** Compose the dashboard's complete, explicitly scoped totals from their owning D1 databases. */
export async function dashboardReportService(workerEnv, { nowDate = new Date() } = {}) {
  const cache =
    workerEnv?.ENVIRONMENT !== 'test' && typeof caches !== 'undefined' && caches?.default
      ? caches.default
      : null;
  const cacheRequest = cache ? new Request(DASHBOARD_CACHE_KEY) : null;

  if (cache && cacheRequest) {
    try {
      const cached = await cache.match(cacheRequest);
      if (cached) {
        return await cached.json();
      }
    } catch {
      // Ignore Cache API read errors and fall through to live D1 queries.
    }
  }

  const academicsDb = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);
  const financeDb = getDomainDb(workerEnv, D1_BINDINGS.FINANCE);
  const throughDate = todayIsoDate({ nowDate });
  const [year, month] = throughDate.split('-').map(Number);
  const calendarMonths = Array.from({ length: 6 }, (_, index) =>
    new Date(Date.UTC(year, month - 6 + index, 1)).toISOString().slice(0, 7)
  );
  const fromDate = `${calendarMonths[0]}-01`;

  const [{ academicSessions: [academicSession = null] }, classes, finance] = await Promise.all([
    listAcademicSessionsPaginated(academicsDb, { isActive: true, limit: 1, offset: 0 }),
    listClassLabels(academicsDb),
    getFinanceDashboardTotals(financeDb, { fromDate, throughDate }),
  ]);

  const [attendance, classTotals] = academicSession ? await Promise.all([
    getDailyAttendanceStatusTotals(
      getDomainDb(workerEnv, D1_BINDINGS.ATTENDANCE), academicSession.id
    ),
    getClassStrengthBySession(getDomainDb(workerEnv, D1_BINDINGS.STUDENTS), academicSession.id),
  ]) : [null, []];

  const countsByClass = new Map();
  for (const { classId, status, total } of classTotals) {
    if (!countsByClass.has(classId)) countsByClass.set(classId, {});
    countsByClass.get(classId)[status] = total;
  }
  const classStrength = academicSession ? classes.map((classInfo) => ({
    ...classInfo,
    ACTIVE: 0,
    INACTIVE: 0,
    ALUMNI: 0,
    LEFT: 0,
    ...countsByClass.get(classInfo.id),
  })) : [];

  const { monthlyPayments, ...financeTotals } = finance;
  const paidByMonth = new Map(monthlyPayments.map(({ month, amountPaise }) => [month, amountPaise]));
  const report = {
    academicSession,
    classCount: classes.length,
    attendance,
    classStrength,
    finance: financeTotals,
    collection: {
      fromDate,
      throughDate,
      months: calendarMonths.map((month) => ({ month, amountPaise: paidByMonth.get(month) ?? 0 })),
    },
  };

  if (cache && cacheRequest) {
    try {
      await cache.put(
        cacheRequest,
        new Response(JSON.stringify({ ...report }), {
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${DASHBOARD_CACHE_TTL_SECONDS}`,
          },
        })
      );
    } catch {
      // Ignore Cache API write errors and return freshly computed report.
    }
  }

  return report;
}
