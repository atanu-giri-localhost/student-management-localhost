import { nowIso } from '@/lib/dates/format';
import { readConfigString } from '@/lib/whatsapp/provider';
import { createAuditOutboxStatement } from '@/modules/audit/audit.service';
import {
  DEFAULT_INSTITUTE_SETTINGS_ID,
  findInstituteSettings,
  updateInstituteSettingsBatch,
} from '@/modules/settings/settings.repository';

export class SettingsServiceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} status
   */
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/**
 * Collect safe, non-secret runtime environment diagnostics from Cloudflare vars.
 *
 * @param {Record<string, unknown>} [workerEnv]
 * @returns {{
 *   whatsappProvider: string,
 *   ogensyncBaseUrl: string,
 *   defaultAcademicSession: string,
 *   environment: string
 * }}
 */
export function buildSettingsDiagnostics(workerEnv = {}) {
  return {
    whatsappProvider: readConfigString(workerEnv, 'WHATSAPP_PROVIDER', 'MOCK') || 'MOCK',
    ogensyncBaseUrl: readConfigString(workerEnv, 'OGENSYNC_BASE_URL', ''),
    defaultAcademicSession: readConfigString(workerEnv, 'DEFAULT_ACADEMIC_SESSION', ''),
    environment: readConfigString(workerEnv, 'ENVIRONMENT', 'development') || 'development',
  };
}

function buildFallbackSettings(workerEnv = {}) {
  const configuredDueDay = Number(readConfigString(workerEnv, 'DEFAULT_DUE_DAY_OF_MONTH', '10'));
  const defaultDueDayOfMonth =
    Number.isInteger(configuredDueDay) && configuredDueDay >= 1 && configuredDueDay <= 28
      ? configuredDueDay
      : 10;

  return {
    id: DEFAULT_INSTITUTE_SETTINGS_ID,
    instituteName:
      readConfigString(workerEnv, 'APP_NAME', 'Apex Coaching Institute') ||
      'Apex Coaching Institute',
    tagline: 'Student Management System',
    defaultDueDayOfMonth,
    supportPhone: null,
    supportEmail: null,
    address: null,
    updatedByUserId: null,
    updatedAt: null,
  };
}

/**
 * Retrieve singleton institute settings together with non-secret diagnostics.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbIdentity
 * @param {Record<string, unknown>} [workerEnv]
 */
export async function getInstituteSettingsService(dbIdentity, workerEnv = {}) {
  const row = await findInstituteSettings(dbIdentity);
  return {
    settings: row || buildFallbackSettings(workerEnv),
    diagnostics: buildSettingsDiagnostics(workerEnv),
  };
}

/**
 * Update singleton institute settings atomically with an `audit_outbox` event.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbIdentity
 * @param {Record<string, unknown>} workerEnv
 * @param {{ userId: string }} actorSession
 * @param {{
 *   instituteName?: string,
 *   tagline?: string | null,
 *   defaultDueDayOfMonth?: number,
 *   supportPhone?: string | null,
 *   supportEmail?: string | null,
 *   address?: string | null
 * }} input
 * @param {{ clientIp?: string, requestId?: string }} meta
 */
export async function updateInstituteSettingsService(
  dbIdentity,
  workerEnv,
  actorSession,
  input,
  meta
) {
  const existing = (await findInstituteSettings(dbIdentity)) || buildFallbackSettings(workerEnv);
  const timestamp = nowIso();

  const nextSettings = {
    instituteName:
      input.instituteName !== undefined ? input.instituteName : existing.instituteName,
    tagline: input.tagline !== undefined ? input.tagline : existing.tagline,
    defaultDueDayOfMonth:
      input.defaultDueDayOfMonth !== undefined
        ? input.defaultDueDayOfMonth
        : existing.defaultDueDayOfMonth,
    supportPhone: input.supportPhone !== undefined ? input.supportPhone : existing.supportPhone,
    supportEmail: input.supportEmail !== undefined ? input.supportEmail : existing.supportEmail,
    address: input.address !== undefined ? input.address : existing.address,
  };

  const auditStatement = createAuditOutboxStatement(dbIdentity, {
    actorUserId: actorSession.userId,
    action: 'UPDATE',
    entityType: 'INSTITUTE_SETTINGS',
    entityId: DEFAULT_INSTITUTE_SETTINGS_ID,
    oldValues: {
      instituteName: existing.instituteName,
      tagline: existing.tagline,
      defaultDueDayOfMonth: existing.defaultDueDayOfMonth,
      supportPhone: existing.supportPhone,
      supportEmail: existing.supportEmail,
      address: existing.address,
    },
    newValues: nextSettings,
    ipAddress: meta?.clientIp ?? null,
    requestId: meta?.requestId ?? null,
    createdAt: timestamp,
  });

  await updateInstituteSettingsBatch(dbIdentity, {
    ...nextSettings,
    updatedByUserId: actorSession.userId,
    updatedAt: timestamp,
    auditStatement,
  });

  const saved = await findInstituteSettings(dbIdentity);
  return {
    settings: saved || {
      id: DEFAULT_INSTITUTE_SETTINGS_ID,
      ...nextSettings,
      updatedByUserId: actorSession.userId,
      updatedAt: timestamp,
    },
    diagnostics: buildSettingsDiagnostics(workerEnv),
  };
}
