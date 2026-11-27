import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { getAttendanceSummaryService } from '@/modules/attendance/attendance.service';
import { listInvoicesService, listPaymentsService } from '@/modules/finance/finance.service';
import { listExaminationsService } from '@/modules/performance/performance.service';
import { listStudentsService } from '@/modules/students/students.service';

/**
 * Read-only reporting services. Each report composes an existing domain service with an
 * explicit row `limit` (page 1) so both paginated JSON and bounded CSV exports share one
 * code path. No SQL lives here; domain repositories remain the single source of queries.
 */

/**
 * @param {Record<string, unknown>} workerEnv
 * @param {{ limit: number, search?: string, lifecycleStatus?: string, classId?: string, academicSessionId?: string, rollNumber?: string }} query
 */
export async function studentsReportService(workerEnv, query) {
  const db = getDomainDb(workerEnv, D1_BINDINGS.STUDENTS);
  const { students, total } = await listStudentsService(db, {
    page: 1,
    pageSize: query.limit,
    search: query.search,
    lifecycleStatus: query.lifecycleStatus,
    classId: query.classId,
    academicSessionId: query.academicSessionId,
    rollNumber: query.rollNumber,
  });
  return { rows: students, total };
}

/**
 * @param {Record<string, unknown>} workerEnv
 * @param {{ limit: number, academicSessionId?: string, classId?: string, subjectId?: string, registerType?: string, fromDate?: string, toDate?: string }} query
 */
export async function attendanceReportService(workerEnv, query) {
  const db = getDomainDb(workerEnv, D1_BINDINGS.ATTENDANCE);
  const { summaries, total } = await getAttendanceSummaryService(db, {
    page: 1,
    pageSize: query.limit,
    academicSessionId: query.academicSessionId,
    classId: query.classId,
    subjectId: query.subjectId,
    registerType: query.registerType,
    fromDate: query.fromDate,
    toDate: query.toDate,
  });
  return { rows: summaries, total };
}

/**
 * @param {Record<string, unknown>} workerEnv
 * @param {{ limit: number, academicSessionId?: string, examType?: string, isPublished?: boolean }} query
 */
export async function examinationsReportService(workerEnv, query) {
  const db = getDomainDb(workerEnv, D1_BINDINGS.PERFORMANCE);
  const { examinations, total } = await listExaminationsService(db, {
    page: 1,
    pageSize: query.limit,
    academicSessionId: query.academicSessionId,
    examType: query.examType,
    isPublished: query.isPublished,
  });
  return { rows: examinations, total };
}

/**
 * Outstanding/aged invoices report (filter by `status` to isolate `UNPAID` / `PARTIALLY_PAID`).
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {{ limit: number, studentId?: string, enrollmentId?: string, status?: string, billingYear?: number, billingMonth?: number }} query
 */
export async function outstandingFeesReportService(workerEnv, query) {
  const db = getDomainDb(workerEnv, D1_BINDINGS.FINANCE);
  const { invoices, total } = await listInvoicesService(db, {
    page: 1,
    pageSize: query.limit,
    studentId: query.studentId,
    enrollmentId: query.enrollmentId,
    status: query.status,
    billingYear: query.billingYear,
    billingMonth: query.billingMonth,
  });
  return { rows: invoices, total };
}

/**
 * Fee collection (payments) report.
 *
 * @param {Record<string, unknown>} workerEnv
 * @param {{ limit: number, studentId?: string, status?: string }} query
 */
export async function feeCollectionReportService(workerEnv, query) {
  const db = getDomainDb(workerEnv, D1_BINDINGS.FINANCE);
  const { payments, total } = await listPaymentsService(db, {
    page: 1,
    pageSize: query.limit,
    studentId: query.studentId,
    status: query.status,
  });
  return { rows: payments, total };
}