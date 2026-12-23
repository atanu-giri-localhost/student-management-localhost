import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { getPlatformProxy, unstable_readConfig } from 'wrangler';
import { D1_BINDINGS, getAllDomainDbs } from '@/lib/cloudflare/bindings';

const require = createRequire(import.meta.url);
const WRANGLER_BIN = path.resolve(
  path.dirname(require.resolve('wrangler/package.json')),
  'bin/wrangler.js'
);

export const DOMAIN_D1_SPECS = Object.freeze([
  { key: 'IDENTITY', binding: D1_BINDINGS.IDENTITY, dbName: 'sms-d1-identity', seedFile: './tests/fixtures/d1/01_identity.sql', tables: 10 },
  { key: 'STUDENTS', binding: D1_BINDINGS.STUDENTS, dbName: 'sms-d1-students', seedFile: './tests/fixtures/d1/02_students.sql', tables: 8 },
  { key: 'ACADEMICS', binding: D1_BINDINGS.ACADEMICS, dbName: 'sms-d1-academics', seedFile: './tests/fixtures/d1/03_academics.sql', tables: 6 },
  { key: 'ATTENDANCE', binding: D1_BINDINGS.ATTENDANCE, dbName: 'sms-d1-attendance', seedFile: './tests/fixtures/d1/04_attendance.sql', tables: 7 },
  { key: 'PERFORMANCE', binding: D1_BINDINGS.PERFORMANCE, dbName: 'sms-d1-performance', seedFile: './tests/fixtures/d1/05_performance.sql', tables: 8 },
  { key: 'FINANCE', binding: D1_BINDINGS.FINANCE, dbName: 'sms-d1-finance', seedFile: './tests/fixtures/d1/06_finance.sql', tables: 12 },
  { key: 'TIMETABLE', binding: D1_BINDINGS.TIMETABLE, dbName: 'sms-d1-timetable', seedFile: './tests/fixtures/d1/07_timetable.sql', tables: 3 },
  { key: 'AUDIT', binding: D1_BINDINGS.AUDIT, dbName: 'sms-d1-audit', tables: 2 },
]);

function runLocalWrangler(args) {
  execFileSync(process.execPath, [WRANGLER_BIN, ...args], {
    cwd: process.cwd(),
    stdio: 'pipe',
    env: {
      ...process.env,
      CI: 'true',
      WRANGLER_WRITE_LOGS: 'false',
      WRANGLER_SEND_METRICS: 'false',
    },
  });
}

function collectSqlFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSqlFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.sql')) {
      files.push(fullPath);
    }
  }
  return files;
}

function computeTemplateKey({ applyMigrations, applySeeds }) {
  const hash = crypto.createHash('sha256');
  hash.update(`mig=${applyMigrations ? 1 : 0};seed=${applySeeds ? 1 : 0};`);
  hash.update(fs.readFileSync(path.resolve('wrangler.toml')));
  for (const dir of [path.resolve(process.cwd(), 'migrations'), path.resolve(process.cwd(), 'tests', 'fixtures', 'd1')]) {
    for (const filePath of collectSqlFiles(dir)) {
      hash.update(path.relative(process.cwd(), filePath).replace(/\\/g, '/'));
      hash.update(fs.readFileSync(filePath));
    }
  }
  return hash.digest('hex').slice(0, 16);
}

function applyMigrationsToPersistDir(targetPersistDir) {
  for (const spec of DOMAIN_D1_SPECS) {
    runLocalWrangler([
      'd1',
      'migrations',
      'apply',
      spec.dbName,
      '--local',
      '--force',
      '--persist-to',
      targetPersistDir,
    ]);
  }
}

function applySeedsToPersistDir(targetPersistDir) {
  for (const spec of DOMAIN_D1_SPECS) {
    if (!spec.seedFile) continue;
    runLocalWrangler([
      'd1',
      'execute',
      spec.dbName,
      '--local',
      '--persist-to',
      targetPersistDir,
      '--file',
      spec.seedFile,
    ]);
  }
}

function populatePersistDirFromWrangler(targetPersistDir, { applyMigrations, applySeeds }) {
  if (!applyMigrations) return;
  applyMigrationsToPersistDir(targetPersistDir);
  if (applySeeds) {
    applySeedsToPersistDir(targetPersistDir);
  }
}

async function prepareCachedTemplatePersistDir({ applyMigrations, applySeeds }) {
  const templateKey = computeTemplateKey({ applyMigrations, applySeeds });
  const cacheDir = path.join(os.tmpdir(), `sms-8d1-template-${templateKey}`);
  const readyMarker = path.join(cacheDir, '.ready');
  const lockDir = path.join(os.tmpdir(), `sms-8d1-lock-${templateKey}`);

  if (fs.existsSync(readyMarker)) {
    return cacheDir;
  }

  // Reuse the migrated-only template when seeding so globalSetup does not run 8 migrations twice.
  const baseMigratedDir = applySeeds
    ? await prepareCachedTemplatePersistDir({ applyMigrations, applySeeds: false })
    : null;

  const deadline = Date.now() + 240_000;
  let acquired = false;
  while (Date.now() < deadline) {
    if (fs.existsSync(readyMarker)) {
      return cacheDir;
    }
    try {
      fs.mkdirSync(lockDir);
      acquired = true;
      break;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        const lockStat = fs.statSync(lockDir);
        if (Date.now() - lockStat.mtimeMs > 300_000) {
          fs.rmSync(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  if (!acquired) {
    if (fs.existsSync(readyMarker)) return cacheDir;
    throw new Error('Timed out waiting for cached 8-D1 test template initialization.');
  }

  try {
    if (!fs.existsSync(readyMarker)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
      if (baseMigratedDir) {
        fs.cpSync(baseMigratedDir, cacheDir, { recursive: true });
        fs.rmSync(readyMarker, { force: true });
        applySeedsToPersistDir(cacheDir);
      } else {
        fs.mkdirSync(cacheDir, { recursive: true });
        applyMigrationsToPersistDir(cacheDir);
      }
      fs.writeFileSync(readyMarker, new Date().toISOString());
    }
    return cacheDir;
  } finally {
    fs.rmSync(lockDir, { recursive: true, force: true });
  }
}

/**
 * Pre-warm the cached 8-D1 Wrangler template directory ahead of parallel test workers.
 *
 * @param {{ applyMigrations?: boolean, applySeeds?: boolean }} [options]
 */
export async function prewarmMultiD1Template(options = {}) {
  const { applyMigrations = true, applySeeds = true } = options;
  if (!applyMigrations) return null;
  return await prepareCachedTemplatePersistDir({ applyMigrations, applySeeds });
}

/**
 * Create an isolated local Wrangler `getPlatformProxy` instance exposing all 8 D1 bindings.
 * Uses a temporary persistence directory by default and never touches remote resources.
 *
 * @param {{
 *   applyMigrations?: boolean,
 *   applySeeds?: boolean,
 *   fresh?: boolean,
 *   persistDir?: string,
 * }} [options]
 */
export async function createMultiD1Proxy(options = {}) {
  const { applyMigrations = false, applySeeds = false, fresh = false, persistDir } = options;
  const ownsPersistDir = !persistDir;
  const resolvedPersistDir = persistDir || fs.mkdtempSync(path.join(os.tmpdir(), 'sms-8d1-test-'));

  if (applyMigrations) {
    if (fresh) {
      populatePersistDirFromWrangler(resolvedPersistDir, { applyMigrations, applySeeds });
    } else {
      const templateDir = await prepareCachedTemplatePersistDir({ applyMigrations, applySeeds });
      fs.cpSync(templateDir, resolvedPersistDir, { recursive: true });
      fs.rmSync(path.join(resolvedPersistDir, '.ready'), { force: true });
    }
  }

  // Integration tests exercise bindings directly and run before the Worker assets are built.
  // Inherit the storage bindings without loading local dev credentials or starting the app.
  const { compatibility_date, compatibility_flags, d1_databases, r2_buckets } =
    unstable_readConfig({ config: './wrangler.toml' });
  const configPath = path.join(resolvedPersistDir, 'wrangler.test.json');
  fs.writeFileSync(configPath, JSON.stringify({
    name: 'sms-integration-tests',
    compatibility_date,
    compatibility_flags,
    d1_databases,
    r2_buckets,
  }));
  const proxy = await getPlatformProxy({
    configPath,
    envFiles: [],
    persist: { path: path.join(resolvedPersistDir, 'v3') },
  });

  const dbs = getAllDomainDbs(proxy.env);

  return {
    proxy,
    env: proxy.env,
    dbs,
    persistDir: resolvedPersistDir,
    async cleanup() {
      await proxy.dispose();
      if (ownsPersistDir) {
        fs.rmSync(resolvedPersistDir, { recursive: true, force: true });
      }
    },
  };
}
