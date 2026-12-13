/**
 * Role-scoped Data Transfer Object (DTO) mappers for Admin Reports (`/api/v1/reports/*`).
 */

/**
 * @typedef {Object} DashboardReportDto
 * @property {Record<string, any> | null} academicSession
 * @property {number} classCount
 * @property {{ PRESENT: number, ABSENT: number, LATE: number, LEAVE: number } | null} attendance
 * @property {Array<Record<string, any>>} classStrength
 * @property {{
 *   invoiceCount: number,
 *   netBilledPaise: number,
 *   appliedPaise: number,
 *   outstandingPaise: number,
 *   overdueCount: number,
 *   postedPaymentCount: number,
 *   collectedPaise: number
 * }} finance
 * @property {{
 *   fromDate: string,
 *   throughDate: string,
 *   months: Array<{ month: string, amountPaise: number }>
 * }} collection
 */

/**
 * @typedef {Object} TabularReportDto
 * @property {Array<Record<string, any>>} rows
 * @property {number} total
 * @property {string[]} columns
 * @property {Record<string, number>} [summary]
 */

/**
 * Project the executive dashboard report payload.
 *
 * @param {Record<string, any>} report
 * @returns {DashboardReportDto}
 */
export function toDashboardReportDto(report) {
  return {
    academicSession: report.academicSession ?? null,
    classCount: Number(report.classCount ?? 0),
    attendance: report.attendance ?? null,
    classStrength: Array.isArray(report.classStrength) ? report.classStrength : [],
    finance: {
      invoiceCount: Number(report.finance?.invoiceCount ?? 0),
      netBilledPaise: Number(report.finance?.netBilledPaise ?? 0),
      appliedPaise: Number(report.finance?.appliedPaise ?? 0),
      outstandingPaise: Number(report.finance?.outstandingPaise ?? 0),
      overdueCount: Number(report.finance?.overdueCount ?? 0),
      postedPaymentCount: Number(report.finance?.postedPaymentCount ?? 0),
      collectedPaise: Number(report.finance?.collectedPaise ?? 0),
    },
    collection: {
      fromDate: String(report.collection?.fromDate ?? ''),
      throughDate: String(report.collection?.throughDate ?? ''),
      months: Array.isArray(report.collection?.months)
        ? report.collection.months.map((m) => ({
            month: String(m.month),
            amountPaise: Number(m.amountPaise ?? 0),
          }))
        : [],
    },
  };
}

/**
 * Project a tabular report payload with explicit column allow-listing when provided.
 *
 * @param {TabularReportDto} result
 * @returns {TabularReportDto}
 */
export function toTabularReportDto(result) {
  const rows = Array.isArray(result.rows) ? result.rows : [];
  const columns = Array.isArray(result.columns) ? result.columns : [];
  const out = {
    rows,
    total: Number.isInteger(result.total) && result.total >= 0 ? result.total : rows.length,
    columns,
  };
  if (result.summary && typeof result.summary === 'object') {
    out.summary = result.summary;
  }
  return out;
}
