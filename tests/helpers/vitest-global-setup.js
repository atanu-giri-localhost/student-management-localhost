import { prewarmMultiD1Template } from './multi-d1-proxy';

/**
 * Pre-warm the cached 8-D1 Wrangler persistence directory once before test workers start
 * so parallel integration workers do not contend on cold Wrangler migrations.
 */
export async function setup() {
  await prewarmMultiD1Template({ applyMigrations: true, applySeeds: false });
  await prewarmMultiD1Template({ applyMigrations: true, applySeeds: true });
}
