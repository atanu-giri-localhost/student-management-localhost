/**
 * Direct Cloudflare D1 (`DB_STUDENTS`) repository for `file_objects`.
 */

function mapFileRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    r2ObjectKey: row.r2_object_key,
    category: row.category,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    ownerEntityType: row.owner_entity_type ?? null,
    ownerEntityId: row.owner_entity_id ?? null,
    uploadedByUserId: row.uploaded_by_user_id ?? null,
    createdAt: row.created_at,
  };
}

export async function findFileObjectById(dbStudents, fileId) {
  const row = await dbStudents
    .prepare(
      `SELECT
         id, r2_object_key, category, mime_type, size_bytes,
         owner_entity_type, owner_entity_id, uploaded_by_user_id, created_at
       FROM file_objects
       WHERE id = ?
       LIMIT 1`
    )
    .bind(fileId)
    .first();

  return mapFileRow(row);
}

export async function insertFileObjectBatch(dbStudents, { fileRecord, auditStatement }) {
  return await dbStudents.batch([
    dbStudents
      .prepare(
        `INSERT INTO file_objects (
          id, r2_object_key, category, mime_type, size_bytes,
          owner_entity_type, owner_entity_id, uploaded_by_user_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        fileRecord.id,
        fileRecord.r2ObjectKey,
        fileRecord.category,
        fileRecord.mimeType,
        fileRecord.sizeBytes,
        fileRecord.ownerEntityType ?? null,
        fileRecord.ownerEntityId ?? null,
        fileRecord.uploadedByUserId ?? null,
        fileRecord.createdAt
      ),
    auditStatement,
  ]);
}

export async function deleteFileObjectBatch(dbStudents, { fileId, auditStatement }) {
  return await dbStudents.batch([
    dbStudents.prepare('DELETE FROM file_objects WHERE id = ?').bind(fileId),
    auditStatement,
  ]);
}

/**
 * List uploaded file object metadata with bounded pagination and optional filters.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbStudents
 * @param {{
 *   ownerEntityType?: string,
 *   ownerEntityId?: string,
 *   category?: string,
 *   limit: number,
 *   offset: number
 * }} filters
 */
export async function listFilesPaginated(dbStudents, filters) {
  const where = [];
  const params = [];

  if (filters.ownerEntityType) {
    where.push('owner_entity_type = ?');
    params.push(filters.ownerEntityType);
  }
  if (filters.ownerEntityId) {
    where.push('owner_entity_id = ?');
    params.push(filters.ownerEntityId);
  }
  if (filters.category) {
    where.push('category = ?');
    params.push(filters.category);
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRes, rowsRes] = await dbStudents.batch([
    dbStudents
      .prepare(`SELECT COUNT(*) AS total FROM file_objects ${clause}`)
      .bind(...params),
    dbStudents
      .prepare(
        `SELECT
           id, r2_object_key, category, mime_type, size_bytes,
           owner_entity_type, owner_entity_id, uploaded_by_user_id, created_at
         FROM file_objects
         ${clause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, filters.limit, filters.offset),
  ]);

  return {
    total: Number(countRes.results[0]?.total ?? 0),
    files: (rowsRes.results || []).map(mapFileRow),
  };
}
