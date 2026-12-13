import { getClientIp, requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, getStorage, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { assertSameOrigin } from '@/lib/http/csrf';
import { createRequestId, jsonError, jsonOk, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues } from '@/lib/validation/common';
import { assertCanListFiles, assertCanUploadFile } from '@/modules/files/files.permissions';
import {
  listFilesQuerySchema,
  MAX_FILE_SIZE_BYTES,
  uploadFileFieldsSchema,
} from '@/modules/files/files.schemas';
import {
  FilesServiceError,
  listFilesService,
  uploadFileService,
} from '@/modules/files/files.service';

export async function GET(request) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const permissionError = assertCanListFiles(auth.session, requestId);
    if (permissionError) return permissionError;

    const sp = new URL(request.url).searchParams;
    const parsedQuery = listFilesQuerySchema.safeParse({
      page: sp.get('page') ?? undefined,
      pageSize: sp.get('pageSize') ?? undefined,
      ownerEntityType: sp.get('ownerEntityType') ?? undefined,
      ownerEntityId: sp.get('ownerEntityId') ?? undefined,
      category: sp.get('category') ?? undefined,
    });
    if (!parsedQuery.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid file list query parameters.', {
        status: 400,
        details: formatZodIssues(parsedQuery.error),
        requestId,
      });
    }

    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const { total, files } = await listFilesService(dbStudents, parsedQuery.data);
    return jsonPaginated(
      files,
      {
        page: parsedQuery.data.page,
        pageSize: parsedQuery.data.pageSize,
        total,
      },
      { requestId }
    );
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof FilesServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('FILE_LIST_FAILED', 'Unable to list files.', { status: 500, requestId });
  }
}

export async function POST(request) {
  const requestId = createRequestId(request);
  try {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) return auth.response;

    const csrfError = assertSameOrigin(request, { workerEnv: auth.workerEnv, requestId });
    if (csrfError) return csrfError;

    const permissionError = assertCanUploadFile(auth.session, requestId);
    if (permissionError) return permissionError;

    let formData;
    try {
      formData = await request.formData();
    } catch {
      return jsonError('VALIDATION_ERROR', 'Expected multipart/form-data upload.', {
        status: 400,
        requestId,
      });
    }

    const file = formData.get('file');
    if (!file || typeof file.arrayBuffer !== 'function') {
      return jsonError('VALIDATION_ERROR', 'A file field is required.', {
        status: 400,
        requestId,
      });
    }

    if (typeof file.size === 'number' && (file.size <= 0 || file.size > MAX_FILE_SIZE_BYTES)) {
      return jsonError(
        'VALIDATION_ERROR',
        `File size must be between 1 byte and ${MAX_FILE_SIZE_BYTES} bytes (5 MB).`,
        { status: 400, requestId }
      );
    }

    const fields = {
      category: formData.get('category'),
      ownerEntityType: formData.get('ownerEntityType') || undefined,
      ownerEntityId: formData.get('ownerEntityId') || undefined,
    };
    const parsedFields = uploadFileFieldsSchema.safeParse(fields);
    if (!parsedFields.success) {
      return jsonError('VALIDATION_ERROR', 'Invalid file upload metadata.', {
        status: 400,
        details: formatZodIssues(parsedFields.error),
        requestId,
      });
    }

    const dbStudents = getDomainDb(auth.workerEnv, D1_BINDINGS.STUDENTS);
    const storage = getStorage(auth.workerEnv);
    const fileBytes = await file.arrayBuffer();

    const dto = await uploadFileService(
      dbStudents,
      storage,
      auth.session,
      {
        fileBytes,
        declaredMime: file.type || null,
        category: parsedFields.data.category,
        ownerEntityType: parsedFields.data.ownerEntityType ?? null,
        ownerEntityId: parsedFields.data.ownerEntityId ?? null,
      },
      { clientIp: getClientIp(request), requestId, workerEnv: auth.workerEnv }
    );

    return jsonOk(dto, { status: 201, requestId });
  } catch (error) {
    if (error instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', error.message, { status: 503, requestId });
    }
    if (error instanceof FilesServiceError) {
      return jsonError(error.code, error.message, { status: error.status, requestId });
    }
    return jsonError('FILE_UPLOAD_FAILED', 'Unable to upload file.', { status: 500, requestId });
  }
}
