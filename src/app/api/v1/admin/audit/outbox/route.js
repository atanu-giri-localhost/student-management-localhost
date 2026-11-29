import { requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb, WorkerBindingError } from '@/lib/cloudflare/bindings';
import { createRequestId, jsonError, jsonOk } from '@/lib/http/response';
import { assertCanAccessAudit } from '@/modules/audit/audit.permissions';
import { countOutboxStatuses } from '@/modules/audit/audit.repository';

const OUTBOX_DOMAIN_TARGETS = [
  { domain: 'IDENTITY', binding: D1_BINDINGS.IDENTITY },
  { domain: 'STUDENTS', binding: D1_BINDINGS.STUDENTS },
  { domain: 'ATTENDANCE', binding: D1_BINDINGS.ATTENDANCE },
  { domain: 'FINANCE', binding: D1_BINDINGS.FINANCE },
];

export async function GET(request) {
  const requestId = createRequestId(request);

  const auth = await requireAuth(request, { requestId });
  if (!auth.ok) {
    return auth.response;
  }

  const forbidden = assertCanAccessAudit(auth.session, requestId);
  if (forbidden) {
    return forbidden;
  }

  try {
    const domains = [];
    let totalPending = 0;
    let totalFailed = 0;
    let totalDelivered = 0;

    for (const target of OUTBOX_DOMAIN_TARGETS) {
      const domainDb = getDomainDb(auth.workerEnv, target.binding);
      const counts = await countOutboxStatuses(domainDb);
      totalPending += counts.pending;
      totalFailed += counts.failed;
      totalDelivered += counts.delivered;
      domains.push({
        domain: target.domain,
        pending: counts.pending,
        failed: counts.failed,
        delivered: counts.delivered,
      });
    }

    return jsonOk(
      {
        summary: {
          totalPending,
          totalFailed,
          totalDelivered,
        },
        domains,
      },
      { requestId }
    );
  } catch (err) {
    if (err instanceof WorkerBindingError) {
      return jsonError('DB_UNAVAILABLE', err.message, { status: 503, requestId });
    }
    return jsonError('INTERNAL_ERROR', 'Unable to inspect audit outbox status.', {
      status: 500,
      requestId,
    });
  }
}
