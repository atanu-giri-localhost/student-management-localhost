import { requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { csvResponse, toCsv } from '@/lib/export/csv';
import { createRequestId, jsonError } from '@/lib/http/response';
import { formatZodIssues } from '@/lib/validation/common';
import { assertCanManageStudents } from '@/modules/students/students.permissions';
import { listStudentsQuerySchema } from '@/modules/students/students.schemas';
import { listStudentsService, StudentsServiceError } from '@/modules/students/students.service';

const EXPORT_LIMIT = 5000;
const CLASS_CHUNK_SIZE = 90;

const EXPORT_COLUMNS = [
  'Admission Number',
  'Name',
  'Class',
  'Roll',
  'Gender',
  'Date of Birth',
  'Blood Group',
  'Contact Phone',
  'Admission Date',
  'Emergency Contact',
  'Emergency Phone',
  'Status',
];

export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const permissionError = assertCanManageStudents(auth.session, requestId);
  if (permissionError) return permissionError;

  try {
    const url = new URL(request.url);
    const rawQuery = {
      page: 1,
      search: url.searchParams.get('search') ?? undefined,
      lifecycleStatus: url.searchParams.get('lifecycleStatus') ?? undefined,
      gender: url.searchParams.get('gender') ?? undefined,
      bloodGroup: url.searchParams.get('bloodGroup') ?? undefined,
      classId: url.searchParams.get('classId') ?? undefined,
      academicSessionId: url.searchParams.get('academicSessionId') ?? undefined,
      rollNumber: url.searchParams.get('rollNumber') ?? undefined,
    };

    const parsed = listStudentsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid student export query parameters.', {
        status: 400,
        details: formatZodIssues(parsed.error),
        requestId,
      });
    }

    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const { students, total } = await listStudentsService(dbStudents, {
      ...parsed.data,
      pageSize: EXPORT_LIMIT,
    });

    const classIds = [...new Set(students.map((s) => s.classId).filter(Boolean))];
    const classMap = new Map();
    if (classIds.length > 0) {
      const dbAcademics = getDomainDb(auth.workerEnv, D1_BINDINGS.ACADEMICS);
      const classStatements = [];
      for (let i = 0; i < classIds.length; i += CLASS_CHUNK_SIZE) {
        const chunk = classIds.slice(i, i + CLASS_CHUNK_SIZE);
        const placeholders = chunk.map(() => '?').join(',');
        classStatements.push(
          dbAcademics
            .prepare(`SELECT id, name, section FROM classes WHERE id IN (${placeholders})`)
            .bind(...chunk)
        );
      }
      const classResults = await dbAcademics.batch(classStatements);
      for (const res of classResults) {
        for (const c of res.results || []) {
          classMap.set(c.id, `${c.name}${c.section ? ` - ${c.section}` : ''}`);
        }
      }
    }

    const rows = students.map((s) => ({
      'Admission Number': s.admissionNumber,
      Name: s.fullName,
      Class: classMap.get(s.classId) || s.classId || '',
      Roll: s.rollNumber || '',
      Gender: s.gender || '',
      'Date of Birth': s.dateOfBirth || '',
      'Blood Group': s.bloodGroup || '',
      'Contact Phone': s.contactPhone || '',
      'Admission Date': s.admissionDate || '',
      'Emergency Contact': s.emergencyContactName || '',
      'Emergency Phone': s.emergencyContactPhone || '',
      Status: s.lifecycleStatus || '',
    }));

    const csv = `\uFEFF${toCsv(rows, EXPORT_COLUMNS)}`;
    const response = csvResponse('students', csv, requestId);
    response.headers.set('Cache-Control', 'private, no-store');
    if (total > EXPORT_LIMIT) {
      response.headers.set('X-Export-Truncated', 'true');
    }
    return response;
  } catch (error) {
    if (error instanceof StudentsServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    if (error?.name === 'WorkerBindingError') {
      return jsonError('SERVICE_UNAVAILABLE', 'Required database binding is unavailable.', {
        status: 503,
        requestId,
      });
    }
    return jsonError('STUDENT_EXPORT_FAILED', 'Unable to export students.', {
      status: 500,
      requestId,
    });
  }
}