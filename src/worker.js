import vinextHandler from 'vinext/server/fetch-handler';
import { reconcileAuditOutboxes } from '@/modules/audit/audit.service';

export default {
  ...vinextHandler,

  async scheduled(_controller, env) {
    const result = await reconcileAuditOutboxes(env, { batchSize: 50 });
    if (!result.ok) {
      console.error(JSON.stringify({ event: 'AUDIT_RECONCILIATION_FAILED', ...result }));
      throw new Error('Audit reconciliation did not complete.');
    }
  },
};
