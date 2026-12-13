import { csvResponse, toCsv } from '@/lib/export/csv';
import { createRequestId, jsonError, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues } from '@/lib/validation/common';
import { toTabularReportDto } from '@/modules/reports/reports.dto';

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
export async function runReport({
  request,
  schema,
  service,
  workerEnv,
  filename,
  requestId,
  columns,
}) {
  const url = new URL(request.url);
  const raw = {};
  for (const [key, value] of url.searchParams.entries()) {
    if (value !== '') {
      raw[key] = value;
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid report query parameters.', {
      status: 400,
      details: formatZodIssues(parsed.error),
      requestId,
    });
  }

  const { format, page, pageSize, ...filters } = parsed.data;
  const targetPage = format === 'csv' ? 1 : page;
  const limit = format === 'csv' ? CSV_EXPORT_LIMIT : pageSize;

  let result;
  try {
    result = toTabularReportDto(
      await service(workerEnv, { ...filters, page: targetPage, limit })
    );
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
    const resolvedColumns =
      Array.isArray(columns) && columns.length > 0 ? columns : result.columns;
    const response = csvResponse(filename, toCsv(result.rows, resolvedColumns), requestId);
    response.headers.set('Cache-Control', 'private, no-store');
    if (Number.isInteger(result.total) && result.total > result.rows.length) {
      response.headers.set('X-Export-Truncated', 'true');
      response.headers.set('X-Export-Total', String(result.total));
    }
    return response;
  }

  if (result.summary && typeof result.summary === 'object') {
    const total = Number.isInteger(result.total) && result.total >= 0 ? result.total : 0;
    const totalPages = Math.ceil(total / pageSize);
    return Response.json(
      {
        data: result.rows,
        pagination: {
          page,
          pageSize,
          total,
          totalPages,
        },
        summary: result.summary,
        meta: {
          requestId,
          ...result.summary,
        },
      },
      {
        status: 200,
        headers: { 'X-Request-Id': requestId },
      }
    );
  }

  return jsonPaginated(result.rows, { page, pageSize, total: result.total }, { requestId });
}

export { createRequestId };