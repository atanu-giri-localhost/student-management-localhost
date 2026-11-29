/**
 * RFC 4180 CSV serialization helpers with spreadsheet formula-injection neutralization.
 *
 * Used by `/api/v1/reports/*` export endpoints to stream downloadable CSV files.
 */

const FORMULA_PREFIX_PATTERN = /^[\s]*[=+\-@]/;
const CONTROL_PREFIX_PATTERN = /^[\t\r]/;

/**
 * Escape a single cell value for CSV output.
 *
 * Neutralizes spreadsheet formula injection (cells beginning with `=`, `+`, `-`, `@`,
 * or a leading tab/carriage return are prefixed with a single quote) and quotes cells
 * containing commas, quotes, or newlines per RFC 4180.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) {
    return '';
  }

  let text = typeof value === 'string' ? value : String(value);

  if (FORMULA_PREFIX_PATTERN.test(text) || CONTROL_PREFIX_PATTERN.test(text)) {
    text = `'${text}`;
  }

  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

/**
 * Derive an ordered column list from a set of row objects.
 *
 * Columns are collected in first-seen key order across all rows so exports remain
 * stable without hard-coding domain-specific field names.
 *
 * @param {Record<string, unknown>[]} rows
 * @returns {string[]}
 */
export function deriveColumns(rows) {
  const seen = new Set();
  const columns = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  return columns;
}

/**
 * Serialize rows into an RFC 4180 CSV string.
 *
 * @param {Record<string, unknown>[]} rows
 * @param {string[]} [columns] Optional explicit column order; derived from rows when omitted.
 * @returns {string} CSV text terminated with a trailing CRLF.
 */
export function toCsv(rows, columns) {
  const cols = Array.isArray(columns) && columns.length > 0 ? columns : deriveColumns(rows);
  const lines = [cols.map(escapeCsvCell).join(',')];

  for (const row of rows) {
    const record = row && typeof row === 'object' ? row : {};
    lines.push(cols.map((col) => escapeCsvCell(record[col])).join(','));
  }

  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Build a `text/csv` download Response with the standard request-id header.
 *
 * @param {string} filename Base filename (without extension).
 * @param {string} csv CSV text body.
 * @param {string} requestId
 * @returns {Response}
 */
export function csvResponse(filename, csv, requestId) {
  const safeName = String(filename || 'export').replace(/[^A-Za-z0-9._-]/g, '_');
  const headers = new Headers({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${safeName}.csv"`,
    'X-Request-Id': requestId || '',
  });
  return new Response(csv, { status: 200, headers });
}