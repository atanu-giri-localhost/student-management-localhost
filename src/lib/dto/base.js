/**
 * Shared DTO normalization helpers and JSDoc typedefs across domain modules.
 */

/**
 * @typedef {{ page: number, pageSize: number, total: number, totalPages?: number }} PaginationDto
 */

/**
 * @typedef {{ requestId: string, [key: string]: unknown }} ApiMetaDto
 */

/**
 * Coerce a nullable string value cleanly (`null` when nullish or blank).
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function toNullableString(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const str = String(value);
  return str.length > 0 ? str : null;
}

/**
 * Coerce a SQLite integer boolean (`0`/`1`) or boolean into a strict boolean.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function toBooleanFlag(value) {
  return value === true || value === 1 || value === '1';
}

/**
 * Map a list of records through a DTO mapper function cleanly.
 *
 * @template TInput
 * @template TOutput
 * @param {TInput[] | null | undefined} rows
 * @param {(row: TInput) => TOutput} mapper
 * @returns {TOutput[]}
 */
export function mapDtoList(rows, mapper) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return [];
  }
  return rows.map((row) => mapper(row));
}
