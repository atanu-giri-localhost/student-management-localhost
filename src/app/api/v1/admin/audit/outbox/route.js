import { requireAuth } from '@/lib/auth/session';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { withApiHandler } from '@/lib/http/api-handler';
import { jsonOk } from '@/lib/http/response';
import { toAuditOutboxOverviewDto } from '@/modules/audit/audit.dto';
import { assertCanAccessAudit } from '@/modules/audit/audit.permissions';
import { countOutboxStatuses } from '@/modules/audit/audit.repository';

const OUTBOX_DOMAIN_TARGETS = [
  { domain: 'IDENTITY', binding: D1_BINDINGS.IDENTITY },
  { domain: 'STUDENTS', binding: D1_BINDINGS.STUDENTS },
  { domain: 'ATTENDANCE', binding: D1_BINDINGS.ATTENDANCE },
  { domain: 'PERFORMANCE', binding: D1_BINDINGS.PERFORMANCE },
  { domain: 'FINANCE', binding: D1_BINDINGS.FINANCE },
];

export const GET = withApiHandler(
  async (request, _context, { requestId }) => {
    const auth = await requireAuth(request, { requestId });
    if (!auth.ok) {
      return auth.response;
    }

    const forbidden = assertCanAccessAudit(auth.session, requestId);
    if (forbidden) {
      return forbidden;
    }

    const domains = await Promise.all(
      OUTBOX_DOMAIN_TARGETS.map(async (target) => {
        const domainDb = getDomainDb(auth.workerEnv, target.binding);
        try {
          const counts = await countOutboxStatuses(domainDb);
          return {
            domain: target.domain,
            pending: counts.pending,
            failed: counts.failed,
            delivered: counts.delivered,
          };
        } catch (err) {
          if (
            target.binding === D1_BINDINGS.PERFORMANCE &&
            typeof err?.message === 'string' &&
            err.message.includes('no such table')
          ) {
            return {
              domain: target.domain,
              pending: 0,
              failed: 0,
              delivered: 0,
            };
          }
          throw err;
        }
      })
    );

    return jsonOk(toAuditOutboxOverviewDto(domains), { requestId });
  },
  {
    fallbackCode: 'INTERNAL_ERROR',
    fallbackMessage: 'Unable to inspect audit outbox status.',
    fallbackStatus: 500,
  }
);
