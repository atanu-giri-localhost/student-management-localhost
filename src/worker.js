import vinextHandler from 'vinext/server/fetch-handler';
import { D1_BINDINGS, getDomainDb } from '@/lib/cloudflare/bindings';
import { pruneDeliveredOutboxEvents } from '@/modules/audit/audit.repository';
import { AUDIT_OUTBOX_DOMAINS } from '@/modules/audit/audit.schemas';
import { reconcileAuditOutboxes } from '@/modules/audit/audit.service';
import { purgeExpiredOtpRateLimits } from '@/modules/auth/auth.repository';

const MAX_CRON_DRAIN_ROUNDS = 10;
const CRON_BATCH_SIZE = 50;
const RETENTION_DELETE_LIMIT = 500;
const RETENTION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const OTP_RATE_LIMIT_RETENTION_WINDOW_MS = 48 * 60 * 60 * 1000;

async function drainAuditOutboxes(env) {
  let lastResult = { ok: true, totalAttempted: 0, totalDelivered: 0, totalFailed: 0 };

  for (let round = 0; round < MAX_CRON_DRAIN_ROUNDS; round++) {
    const result = await reconcileAuditOutboxes(env, { batchSize: CRON_BATCH_SIZE });
    lastResult = result;
    if (!result.ok || result.totalAttempted === 0 || result.totalDelivered === 0) {
      break;
    }
  }

  return lastResult;
}

async function purgeDeliveredAuditOutboxes(env, cutoffIso) {
  for (const domainBinding of AUDIT_OUTBOX_DOMAINS) {
    try {
      const domainDb = getDomainDb(env, domainBinding);
      await pruneDeliveredOutboxEvents(domainDb, cutoffIso, RETENTION_DELETE_LIMIT);
    } catch (err) {
      if (
        domainBinding === D1_BINDINGS.PERFORMANCE &&
        typeof err?.message === 'string' &&
        err.message.includes('no such table')
      ) {
        continue;
      }
      console.error(
        JSON.stringify({
          event: 'OUTBOX_RETENTION_PURGE_FAILED',
          domain: domainBinding,
          message: String(err?.message || 'Outbox prune failed').slice(0, 200),
        })
      );
    }
  }
}

async function purgeIdentityRetention(env, cutoffIso, otpRateLimitCutoffIso) {
  const dbIdentity = getDomainDb(env, D1_BINDINGS.IDENTITY);
  await dbIdentity.batch([
    dbIdentity
      .prepare(
        `DELETE FROM otp_challenges
         WHERE id IN (SELECT id FROM otp_challenges WHERE expires_at < ? LIMIT ?)`
      )
      .bind(cutoffIso, RETENTION_DELETE_LIMIT),
    dbIdentity
      .prepare(
        `DELETE FROM sessions
         WHERE id IN (
           SELECT id FROM sessions
           WHERE (revoked_at IS NOT NULL AND revoked_at < ?) OR expires_at < ?
           LIMIT ?
         )`
      )
      .bind(cutoffIso, cutoffIso, RETENTION_DELETE_LIMIT),
    dbIdentity
      .prepare(
        `DELETE FROM auth_rate_limits
         WHERE id IN (SELECT id FROM auth_rate_limits WHERE created_at < ? LIMIT ?)`
      )
      .bind(cutoffIso, RETENTION_DELETE_LIMIT),
  ]);
  await purgeExpiredOtpRateLimits(dbIdentity, otpRateLimitCutoffIso);
}

async function purgeAdmissionQueryRateLimits(env, cutoffIso) {
  if (!env?.[D1_BINDINGS.STUDENTS]) {
    return;
  }

  try {
    const dbStudents = getDomainDb(env, D1_BINDINGS.STUDENTS);
    await dbStudents
      .prepare(
        `DELETE FROM admission_query_rate_limits
         WHERE id IN (
           SELECT id FROM admission_query_rate_limits
           WHERE created_at < ?
           LIMIT ?
         )`
      )
      .bind(cutoffIso, RETENTION_DELETE_LIMIT)
      .run();
  } catch (err) {
    if (typeof err?.message === 'string' && err.message.includes('no such table')) {
      return;
    }
    console.error(
      JSON.stringify({
        event: 'ADMISSION_QUERY_RATE_LIMIT_PURGE_FAILED',
        message: String(err?.message || 'Admission query rate-limit purge failed').slice(0, 200),
      })
    );
  }
}

export default {
  ...vinextHandler,

  async scheduled(_controller, env) {
    let reconcileFailed = false;
    try {
      const result = await drainAuditOutboxes(env);
      if (!result.ok) {
        reconcileFailed = true;
        console.error(JSON.stringify({ event: 'AUDIT_RECONCILIATION_FAILED', ...result }));
      }
    } catch (err) {
      reconcileFailed = true;
      console.error(
        JSON.stringify({
          event: 'AUDIT_RECONCILIATION_ERROR',
          message: String(err?.message || 'Audit reconciliation threw unexpectedly').slice(0, 200),
        })
      );
    }

    const nowMs = Date.now();
    const cutoffIso = new Date(nowMs - RETENTION_WINDOW_MS).toISOString();
    const otpRateLimitCutoffIso = new Date(nowMs - OTP_RATE_LIMIT_RETENTION_WINDOW_MS).toISOString();

    await purgeDeliveredAuditOutboxes(env, cutoffIso);

    // OD-15 retention hygiene: purge expired OTP challenges, revoked/expired sessions, and stale rate-limit records
    try {
      await purgeIdentityRetention(env, cutoffIso, otpRateLimitCutoffIso);
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'IDENTITY_RETENTION_PURGE_FAILED',
          message: String(err?.message || 'Identity purge failed').slice(0, 200),
        })
      );
    }

    await purgeAdmissionQueryRateLimits(env, otpRateLimitCutoffIso);

    if (reconcileFailed) {
      throw new Error('Audit reconciliation did not complete.');
    }
  },
};
