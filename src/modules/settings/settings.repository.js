import { toInstituteSettingsDto } from '@/modules/settings/settings.dto';

export const DEFAULT_INSTITUTE_SETTINGS_ID = 'default';

/**
 * Map a raw `institute_settings` row to a camelCase DTO.
 *
 * @param {Record<string, unknown> | null | undefined} row
 */
export function mapInstituteSettingsRow(row) {
  return toInstituteSettingsDto(row);
}

/**
 * Fetch the singleton `institute_settings` row from `DB_IDENTITY`.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbIdentity
 * @returns {Promise<ReturnType<typeof mapInstituteSettingsRow>>}
 */
export async function findInstituteSettings(dbIdentity) {
  const row = await dbIdentity
    .prepare(
      `SELECT id, institute_name, tagline, default_due_day_of_month,
              support_phone, support_email, address, updated_by_user_id, updated_at
       FROM institute_settings
       WHERE id = ?
       LIMIT 1`
    )
    .bind(DEFAULT_INSTITUTE_SETTINGS_ID)
    .first();

  return mapInstituteSettingsRow(row);
}

/**
 * Persist the singleton `institute_settings` row together with an `audit_outbox` entry.
 *
 * @param {import('@cloudflare/workers-types').D1Database} dbIdentity
 * @param {{
 *   instituteName: string,
 *   tagline: string | null,
 *   defaultDueDayOfMonth: number,
 *   supportPhone: string | null,
 *   supportEmail: string | null,
 *   address: string | null,
 *   updatedByUserId: string,
 *   updatedAt: string,
 *   auditStatement: import('@cloudflare/workers-types').D1PreparedStatement
 * }} params
 */
export async function updateInstituteSettingsBatch(
  dbIdentity,
  {
    instituteName,
    tagline,
    defaultDueDayOfMonth,
    supportPhone,
    supportEmail,
    address,
    updatedByUserId,
    updatedAt,
    auditStatement,
  }
) {
  const upsertStmt = dbIdentity
    .prepare(
      `INSERT INTO institute_settings (
         id, institute_name, tagline, default_due_day_of_month,
         support_phone, support_email, address, updated_by_user_id, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         institute_name = excluded.institute_name,
         tagline = excluded.tagline,
         default_due_day_of_month = excluded.default_due_day_of_month,
         support_phone = excluded.support_phone,
         support_email = excluded.support_email,
         address = excluded.address,
         updated_by_user_id = excluded.updated_by_user_id,
         updated_at = excluded.updated_at`
    )
    .bind(
      DEFAULT_INSTITUTE_SETTINGS_ID,
      instituteName,
      tagline,
      defaultDueDayOfMonth,
      supportPhone,
      supportEmail,
      address,
      updatedByUserId,
      updatedAt
    );

  return await dbIdentity.batch([upsertStmt, auditStatement]);
}
