import { resolveSafeRequestId } from '@/lib/http/response';

/**
 * RFC 4180 CSV serialization helpers with spreadsheet formula-injection neutralization.
 *
 * Used by `/api/v1/reports/*` export endpoints to stream downloadable CSV files.
 */

const ZERO_WIDTH_CODE_POINTS = new Set([0x200b, 0x200c, 0x200d, 0xfeff]);
const FORMULA_TRIGGER_CHARS = new Set(['=', '+', '-', '@']);

function hasFormulaOrControlPrefix(text) {
  if (text.length === 0) return false;
  const firstCode = text.charCodeAt(0);
  if ((firstCode >= 0x00 && firstCode <= 0x1f) || firstCode === 0x7f) {
    return true;
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = text.charCodeAt(i);
    if (
      (code >= 0x00 && code <= 0x20) ||
      code === 0x7f ||
      ZERO_WIDTH_CODE_POINTS.has(code) ||
      /\s/.test(ch)
    ) {
      continue;
    }
    return FORMULA_TRIGGER_CHARS.has(ch);
  }
  return false;
}

/**
 * Escape a single cell value for CSV output.
 *
 * Neutralizes spreadsheet formula injection (cells beginning with `=`, `+`, `-`, `@`,
 * including after whitespace/control/zero-width prefixes, or leading ASCII control characters)
 * and quotes cells containing commas, quotes, or newlines per RFC 4180.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) {
    return '';
  }

  let text = typeof value === 'string' ? value : String(value);

  if (hasFormulaOrControlPrefix(text)) {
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
    lines.push(
      cols.map((col) => escapeCsvCell(Object.hasOwn(record, col) ? record[col] : '')).join(',')
    );
  }

  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Build a `text/csv` download Response with security headers and sanitized request ID.
 *
 * @param {string} filename Base filename (without extension).
 * @param {string} csv CSV text body.
 * @param {string} [requestId]
 * @returns {Response}
 */
export function csvResponse(filename, csv, requestId) {
  const safeName = String(filename || 'export').replace(/[^A-Za-z0-9._-]/g, '_');
  const headers = new Headers({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${safeName}.csv"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Request-Id': resolveSafeRequestId(requestId),
  });
  return new Response(csv, { status: 200, headers });
}
