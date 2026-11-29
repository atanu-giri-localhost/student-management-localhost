import { requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { createRequestId, jsonError, jsonPaginated } from '@/lib/http/response';
import { formatZodIssues } from '@/lib/validation/common';
import { assertCanAccessAudit } from '@/modules/audit/audit.permissions';
import { listAuditLogsQuerySchema } from '@/modules/audit/audit.schemas';
import { listAuditLogsService } from '@/modules/audit/audit.service';

/**
 * List central `DB_AUDIT.audit_logs` entries (`GET /api/v1/admin/audit/logs`).
 * Restricted to `SUPER_ADMIN` (OD-01).
 *
 * @param {Request} request
 */
export async function GET(request) {
  const requestId = createRequestId(request);
  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) return auth.response;

  const permissionError = assertCanAccessAudit(auth.session, requestId);
  if (permissionError) return permissionError;

  const sp = new URL(request.url).searchParams;
  const parsed = listAuditLogsQuerySchema.safeParse({
    page: sp.get('page') ?? undefined,
    pageSize: sp.get('pageSize') ?? undefined,
    action: sp.get('action') ?? undefined,
    entityType: sp.get('entityType') ?? undefined,
    actorUserId: sp.get('actorUserId') ?? undefined,
    requestId: sp.get('requestId') ?? undefined,
    fromDate: sp.get('fromDate') ?? undefined,
    toDate: sp.get('toDate') ?? undefined,
  });
  if (!parsed.success) {
    return jsonError('VALIDATION_ERROR', 'Invalid audit log query parameters.', {
      status: 400,
      details: formatZodIssues(parsed.error),
      requestId,
    });
  }

  try {
    const auditDb = getDomainDb(auth.workerEnv, D1_BINDINGS.AUDIT);
    const { logs, total } = await listAuditLogsService(auditDb, parsed.data);
    return jsonPaginated(
      logs,
      { page: parsed.data.page, pageSize: parsed.data.pageSize, total },
      { requestId }
    );
  } catch (error) {
    console.error('Audit log list failed', { requestId, message: error?.message });
    return jsonError('AUDIT_LOG_LIST_FAILED', 'Unable to list audit logs.', {
      status: 500,
      requestId,
    });
  }
}