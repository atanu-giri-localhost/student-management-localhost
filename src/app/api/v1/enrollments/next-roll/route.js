import { requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { formatZodIssues, uuidSchema } from '@/lib/validation/common';
import { assertCanManageStudents } from '@/modules/students/students.permissions';
import { z } from 'zod';

const nextRollQuerySchema = z.object({
  academicSessionId: uuidSchema,
  classId: uuidSchema,
});

/**
 * Compute the next serial roll number (`1`, `2`, `3`, ...) for a class in an academic session
 * (`GET /api/v1/enrollments/next-roll`).
 */
export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const forbidden = assertCanManageStudents(auth.session, requestId);
  if (forbidden) return forbidden;

  try {
    const url = new URL(request.url);
    const parsed = nextRollQuerySchema.safeParse({
      academicSessionId: url.searchParams.get('academicSessionId'),
      classId: url.searchParams.get('classId'),
    });
    if (!parsed.success) {
      return jsonError('VALIDATION_ERROR', 'Valid academicSessionId and classId are required.', {
        status: 400,
        details: formatZodIssues(parsed.error),
        requestId,
      });
    }

    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const { results } = await dbStudents
      .prepare(
        `SELECT roll_number
         FROM enrollments
         WHERE academic_session_id = ?
           AND class_id = ?`
      )
      .bind(parsed.data.academicSessionId, parsed.data.classId)
      .all();

    let maxNumeric = 0;
    let totalCount = 0;
    for (const row of results || []) {
      totalCount += 1;
      const raw = typeof row.roll_number === 'string' ? row.roll_number.trim() : '';
      if (/^\d{1,12}$/.test(raw)) {
        const num = Number.parseInt(raw, 10);
        if (Number.isSafeInteger(num) && num > maxNumeric) {
          maxNumeric = num;
        }
      }
    }

    const nextNumber = maxNumeric > 0 ? maxNumeric + 1 : totalCount + 1;

    return jsonOk(
      {
        nextRollNumber: String(nextNumber),
        existingCount: totalCount,
      },
      { requestId }
    );
  } catch (error) {
    if (error?.name === 'WorkerBindingError') {
      return jsonError('SERVICE_UNAVAILABLE', 'Students database is unavailable.', {
        status: 503,
        requestId,
      });
    }
    return jsonError('NEXT_ROLL_FAILED', 'Unable to compute next roll number.', {
      status: 500,
      requestId,
    });
  }
}
