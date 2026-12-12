import { toNullableString } from '@/lib/dto/base';

/**
 * @typedef {{
 *   id: string,
 *   instituteName: string,
 *   tagline: string | null,
 *   defaultDueDayOfMonth: number,
 *   supportPhone: string | null,
 *   supportEmail: string | null,
 *   address: string | null,
 *   updatedByUserId: string | null,
 *   updatedAt: string | null
 * }} InstituteSettingsDto
 */

/**
 * @typedef {{
 *   whatsappProvider: string,
 *   ogensyncBaseUrl: string,
 *   defaultAcademicSession: string,
 *   environment: string
 * }} SettingsDiagnosticsDto
 */

/**
 * Normalize an `institute_settings` row or fallback object into `InstituteSettingsDto`.
 *
 * @param {Record<string, unknown> | null | undefined} row
 * @returns {InstituteSettingsDto | null}
 */
export function toInstituteSettingsDto(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    instituteName: String(row.institute_name ?? row.instituteName),
    tagline: toNullableString(row.tagline),
    defaultDueDayOfMonth: Number(row.default_due_day_of_month ?? row.defaultDueDayOfMonth),
    supportPhone: toNullableString(row.support_phone ?? row.supportPhone),
    supportEmail: toNullableString(row.support_email ?? row.supportEmail),
    address: toNullableString(row.address),
    updatedByUserId: toNullableString(row.updated_by_user_id ?? row.updatedByUserId),
    updatedAt: toNullableString(row.updated_at ?? row.updatedAt),
  };
}

/**
 * Shape non-secret runtime diagnostics DTO.
 *
 * @param {SettingsDiagnosticsDto} diagnostics
 * @returns {SettingsDiagnosticsDto}
 */
export function toSettingsDiagnosticsDto(diagnostics) {
  return {
    whatsappProvider: String(diagnostics?.whatsappProvider || 'MOCK'),
    ogensyncBaseUrl: String(diagnostics?.ogensyncBaseUrl || ''),
    defaultAcademicSession: String(diagnostics?.defaultAcademicSession || ''),
    environment: String(diagnostics?.environment || 'development'),
  };
}

/**
 * Shape `{ settings, diagnostics }` response payload.
 *
 * @param {{ settings: Record<string, unknown>, diagnostics: SettingsDiagnosticsDto }} payload
 */
export function toSettingsEnvelopeDto({ settings, diagnostics }) {
  return {
    settings: toInstituteSettingsDto(settings),
    diagnostics: toSettingsDiagnosticsDto(diagnostics),
  };
}
