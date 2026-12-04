import vinextHandler from 'vinext/server/fetch-handler';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { reconcileAuditOutboxes } from '@/modules/audit/audit.service';

export default {
  ...vinextHandler,

  async scheduled(_controller, env) {
    const result = await reconcileAuditOutboxes(env, { batchSize: 50 });
    if (!result.ok) {
      console.error(JSON.stringify({ event: 'AUDIT_RECONCILIATION_FAILED', ...result }));
      throw new Error('Audit reconciliation did not complete.');
    }

    // OD-15 retention hygiene: purge expired OTP challenges and revoked sessions older than 30 days
    try {
      const dbIdentity = getDomainDb(env, D1_BINDINGS.IDENTITY);
      const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      await dbIdentity.batch([
        dbIdentity.prepare('DELETE FROM otp_challenges WHERE expires_at < ?').bind(cutoff),
        dbIdentity
          .prepare('DELETE FROM sessions WHERE (revoked_at IS NOT NULL AND revoked_at < ?) OR expires_at < ?')
          .bind(cutoff, cutoff),
      ]);
    } catch (err) {
      console.error(JSON.stringify({ event: 'IDENTITY_RETENTION_PURGE_FAILED', message: err?.message }));
    }
  },
};
