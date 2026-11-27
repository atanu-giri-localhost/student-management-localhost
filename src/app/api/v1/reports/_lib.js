import { createRequestId, jsonError, jsonPaginated } from '@/lib/http/response';
import { csvResponse, toCsv } from '@/lib/export/csv';
import { formatZodIssues } from '@/lib/validation/common';

/** Maximum number of rows exported in a single CSV download. */
export const CSV_EXPORT_LIMIT = 5000;

/**
 * Parse report query parameters, execute a report service, and shape either a
 * paginated JSON envelope or a CSV download based on `format`.
 *
 * @param {object} params
 * @param {Request} params.request
 * @param {import('zod').ZodType} params.schema
 * @param {(workerEnv: Record<string, unknown>, query: { limit: number } & Record<string, unknown>) => Promise<{ rows: Record<string, unknown>[], total: number }>} params.service
 * @param {Record<string, unknown>} params.workerEnv
 * @param {string} params.filename
 * @param {string} params.requestId
 * @returns {Promise<Response>}
 */
export async function runReport({ request, schema, service, workerEnv, filename, requestId }) {
  const url = new URL(request.url);
  const raw = Object.fromEntries(url.searchParams.entries());
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid report query parameters.', {
      status: 400,
      details: formatZodIssues(parsed.error),
      requestId,
    });
  }

  const { format, page, pageSize, ...filters } = parsed.data;
  const limit = format === 'csv' ? CSV_EXPORT_LIMIT : pageSize;

  let result;
  try {
    result = await service(workerEnv, { ...filters, limit });
  } catch (error) {
    console.error('Report generation failed', {
      requestId,
      filename,
      message: error?.message,
    });
    return jsonError('REPORT_FAILED', 'Unable to generate the report.', {
      status: 500,
      requestId,
    });
  }

  if (format === 'csv') {
    return csvResponse(filename, toCsv(result.rows), requestId);
  }

  return jsonPaginated(result.rows, { page, pageSize, total: result.total }, { requestId });
}

export { createRequestId };