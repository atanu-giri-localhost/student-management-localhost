import { D1_BINDINGS, getDomainDb, resolveWorkerEnv } from '@/lib/cloudflare/bindings';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';

/**
 * Public non-PII class list for the Student Roll Number login form (`GET /api/v1/auth/student/classes`).
 *
 * @param {Request} request
 */
export async function GET(request) {
  const requestId = createRequestId(request);
  try {
    const workerEnv = await resolveWorkerEnv();
    const dbAcademics = getDomainDb(workerEnv, D1_BINDINGS.ACADEMICS);
    const { results } = await dbAcademics
      .prepare(
        `SELECT id, name, section, grade_level
         FROM classes
         ORDER BY grade_level ASC, name ASC, section ASC
         LIMIT 100`
      )
      .all();

    const classes = (results || []).map((row) => ({
      id: row.id,
      name: row.name,
      section: row.section ?? null,
      gradeLevel: Number(row.grade_level),
    }));

    return jsonOk(classes, { requestId });
  } catch {
    return jsonError('DB_UNAVAILABLE', 'Unable to load class list.', {
      status: 503,
      requestId,
    });
  }
}
