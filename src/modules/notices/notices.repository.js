/**
 * Direct Cloudflare D1 (`DB_IDENTITY`) repository for `notices`.
 * All queries are parameterized prepared statements; booleans bind as `1`/`0`.
 */

const NOTICE_SELECT_COLUMNS = `
  id, title, body, category, audience, is_pinned, status,
  published_at, expires_at, created_by_user_id, updated_by_user_id,
  created_at, updated_at
`;

function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function buildScopeAndFilterConditions({
  isAdmin,
  allowedAudiences,
  excludeFeeCategory,
  todayIstDate,
  status,
  audience,
  category,
  search,
  includeExpired,
}) {
  const where = [];
  const params = [];

  if (isAdmin) {
    if (includeExpired === false) {
      where.push('(expires_at IS NULL OR expires_at >= ?)');
      params.push(todayIstDate);
    }
  } else {
    where.push("status = 'PUBLISHED'");
    where.push('(expires_at IS NULL OR expires_at >= ?)');
    params.push(todayIstDate);

    const safeAudiences =
      Array.isArray(allowedAudiences) && allowedAudiences.length > 0 ? allowedAudiences : [];
    if (safeAudiences.length === 0) {
      where.push('1 = 0');
    } else {
      const placeholders = safeAudiences.map(() => '?').join(', ');
      where.push(`audience IN (${placeholders})`);
      params.push(...safeAudiences);
    }

    if (excludeFeeCategory) {
      where.push("category != 'FEE'");
    }
  }

  if (status) {
    where.push('status = ?');
    params.push(status);
  }
  if (audience) {
    where.push('audience = ?');
    params.push(audience);
  }
  if (category) {
    where.push('category = ?');
    params.push(category);
  }
  if (search) {
    const term = `%${escapeLikePattern(search)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')");
    params.push(term, term);
  }

  return {
    clause: where.length > 0 ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

/**
 * List notices with bounded pagination, server-enforced RBAC scoping,
 * and (for admins only) global aggregate counts inside one `DB_IDENTITY.batch([...])`.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   isAdmin: boolean,
 *   allowedAudiences: string[] | null,
 *   excludeFeeCategory: boolean,
 *   todayIstDate: string,
 *   status?: string,
 *   audience?: string,
 *   category?: string,
 *   search?: string,
 *   includeExpired?: boolean,
 *   page: number,
 *   pageSize: number,
 * }} params
 */
export async function listNotices({
  db,
  isAdmin,
  allowedAudiences,
  excludeFeeCategory,
  todayIstDate,
  status,
  audience,
  category,
  search,
  includeExpired,
  page,
  pageSize,
}) {
  const { clause, params } = buildScopeAndFilterConditions({
    isAdmin,
    allowedAudiences,
    excludeFeeCategory,
    todayIstDate,
    status,
    audience,
    category,
    search,
    includeExpired,
  });

  const offset = (page - 1) * pageSize;
  const orderBy = isAdmin
    ? 'ORDER BY is_pinned DESC, COALESCE(published_at, created_at) DESC, updated_at DESC, id DESC'
    : 'ORDER BY is_pinned DESC, COALESCE(published_at, created_at) DESC, id DESC';

  const statements = [
    db.prepare(`SELECT COUNT(*) AS total FROM notices ${clause}`).bind(...params),
    db
      .prepare(
        `SELECT ${NOTICE_SELECT_COLUMNS}
         FROM notices
         ${clause}
         ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .bind(...params, pageSize, offset),
  ];

  if (isAdmin) {
    statements.push(
      db.prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status = 'PUBLISHED' THEN 1 ELSE 0 END) AS published,
           SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END) AS draft,
           SUM(CASE WHEN status = 'ARCHIVED' THEN 1 ELSE 0 END) AS archived,
           SUM(CASE WHEN is_pinned = 1 THEN 1 ELSE 0 END) AS pinned
         FROM notices`
      )
    );
  }

  const results = await db.batch(statements);
  const countRes = results[0];
  const rowsRes = results[1];
  const globalCountsRes = isAdmin ? results[2] : null;

  return {
    total: Number(countRes?.results?.[0]?.total ?? 0),
    rows: rowsRes?.results || [],
    globalCountsRow: globalCountsRes?.results?.[0] ?? null,
  };
}

/**
 * Fetch a single notice by ID without role filtering (used by admin mutations).
 *
 * @param {{ db: import('@cloudflare/workers-types').D1Database, id: string }} params
 */
export async function findNoticeById({ db, id }) {
  return await db
    .prepare(`SELECT ${NOTICE_SELECT_COLUMNS} FROM notices WHERE id = ? LIMIT 1`)
    .bind(id)
    .first();
}

/**
 * Fetch a single notice by ID enforcing RBAC visibility, expiry, and student fee wall in SQL.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   id: string,
 *   isAdmin: boolean,
 *   allowedAudiences: string[] | null,
 *   excludeFeeCategory: boolean,
 *   todayIstDate: string,
 * }} params
 */
export async function findNoticeByIdScoped({
  db,
  id,
  isAdmin,
  allowedAudiences,
  excludeFeeCategory,
  todayIstDate,
}) {
  const { clause, params } = buildScopeAndFilterConditions({
    isAdmin,
    allowedAudiences,
    excludeFeeCategory,
    todayIstDate,
    includeExpired: isAdmin ? true : undefined,
  });

  const fullClause = clause ? `${clause} AND id = ?` : 'WHERE id = ?';

  return await db
    .prepare(`SELECT ${NOTICE_SELECT_COLUMNS} FROM notices ${fullClause} LIMIT 1`)
    .bind(...params, id)
    .first();
}

/**
 * Atomically insert a notice and its `audit_outbox` record inside `DB_IDENTITY.batch([...])`.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   record: {
 *     id: string,
 *     title: string,
 *     body: string,
 *     category: string,
 *     audience: string,
 *     isPinned: boolean,
 *     status: string,
 *     publishedAt: string | null,
 *     expiresAt: string | null,
 *     createdByUserId: string | null,
 *     updatedByUserId: string | null,
 *     createdAt: string,
 *     updatedAt: string,
 *   },
 *   auditStatement: import('@cloudflare/workers-types').D1PreparedStatement,
 * }} params
 */
export async function createNoticeWithAudit({ db, record, auditStatement }) {
  const insertStmt = db
    .prepare(
      `INSERT INTO notices (
         id, title, body, category, audience, is_pinned, status,
         published_at, expires_at, created_by_user_id, updated_by_user_id,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      record.id,
      record.title,
      record.body,
      record.category,
      record.audience,
      record.isPinned ? 1 : 0,
      record.status,
      record.publishedAt ?? null,
      record.expiresAt ?? null,
      record.createdByUserId ?? null,
      record.updatedByUserId ?? null,
      record.createdAt,
      record.updatedAt
    );

  return await db.batch([insertStmt, auditStatement]);
}

/**
 * Atomically update a notice and append an `audit_outbox` record inside `DB_IDENTITY.batch([...])`.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   id: string,
 *   title: string,
 *   body: string,
 *   category: string,
 *   audience: string,
 *   isPinned: boolean,
 *   status: string,
 *   publishedAt: string | null,
 *   expiresAt: string | null,
 *   updatedByUserId: string | null,
 *   updatedAt: string,
 *   auditStatement: import('@cloudflare/workers-types').D1PreparedStatement,
 * }} params
 * @returns {Promise<boolean>}
 */
export async function updateNoticeWithAudit({
  db,
  id,
  title,
  body,
  category,
  audience,
  isPinned,
  status,
  publishedAt,
  expiresAt,
  updatedByUserId,
  updatedAt,
  auditStatement,
}) {
  const updateStmt = db
    .prepare(
      `UPDATE notices
       SET title = ?,
           body = ?,
           category = ?,
           audience = ?,
           is_pinned = ?,
           status = ?,
           published_at = ?,
           expires_at = ?,
           updated_by_user_id = ?,
           updated_at = ?
       WHERE id = ?`
    )
    .bind(
      title,
      body,
      category,
      audience,
      isPinned ? 1 : 0,
      status,
      publishedAt ?? null,
      expiresAt ?? null,
      updatedByUserId ?? null,
      updatedAt,
      id
    );

  const results = await db.batch([updateStmt, auditStatement]);
  return Number(results?.[0]?.meta?.changes ?? 0) === 1;
}

/**
 * Atomically delete a notice and append an `audit_outbox` record inside `DB_IDENTITY.batch([...])`.
 *
 * @param {{
 *   db: import('@cloudflare/workers-types').D1Database,
 *   id: string,
 *   auditStatement: import('@cloudflare/workers-types').D1PreparedStatement,
 * }} params
 * @returns {Promise<boolean>}
 */
export async function deleteNoticeWithAudit({ db, id, auditStatement }) {
  const deleteStmt = db.prepare('DELETE FROM notices WHERE id = ?').bind(id);
  const results = await db.batch([deleteStmt, auditStatement]);
  return Number(results?.[0]?.meta?.changes ?? 0) === 1;
}
