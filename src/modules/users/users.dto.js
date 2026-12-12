import { toBooleanFlag, toNullableString } from '@/lib/dto/base';
import { sortRolesCanonically } from '@/lib/portals';

/**
 * @typedef {{
 *   id: string,
 *   phoneNormalized: string,
 *   email: string | null,
 *   isActive: boolean,
 *   roles: string[],
 *   createdAt: string,
 *   updatedAt: string
 * }} UserSummaryDto
 */

/**
 * @typedef {UserSummaryDto & { profiles: Record<string, unknown> }} UserDetailDto
 */

/**
 * Map a raw `DB_IDENTITY.users` row (with `role_names`) into a `UserSummaryDto`.
 *
 * @param {Record<string, unknown> | null | undefined} row
 * @returns {UserSummaryDto | null}
 */
export function toUserSummaryDto(row) {
  if (!row) return null;
  const rawRoles =
    typeof row.role_names === 'string' && row.role_names.length > 0
      ? row.role_names.split(',').filter(Boolean)
      : Array.isArray(row.roles)
        ? row.roles
        : [];

  return {
    id: String(row.id),
    phoneNormalized: String(row.phone_normalized ?? row.phoneNormalized),
    email: toNullableString(row.email),
    isActive: toBooleanFlag(row.is_active ?? row.isActive),
    roles: sortRolesCanonically(rawRoles),
    createdAt: String(row.created_at ?? row.createdAt),
    updatedAt: String(row.updated_at ?? row.updatedAt),
  };
}

/**
 * Attach hydrated domain profiles to a `UserSummaryDto`.
 *
 * @param {UserSummaryDto} user
 * @param {Record<string, unknown>} profiles
 * @returns {UserDetailDto}
 */
export function toUserDetailDto(user, profiles) {
  return {
    ...user,
    profiles: profiles ?? {
      parentProfileId: null,
      teacherProfileId: null,
      studentId: null,
      parentFullName: null,
      teacherFullName: null,
      studentFullName: null,
    },
  };
}
