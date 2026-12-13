/**
 * Role-scoped Data Transfer Objects (DTOs) for the Parents module.
 */

/**
 * @typedef {object} ParentChildLinkDto
 * @property {string} linkId
 * @property {string} studentId
 * @property {string} admissionNumber
 * @property {string} fullName
 * @property {string} lifecycleStatus
 * @property {string | null} photoFileId
 * @property {boolean} isPrimary
 * @property {'VERIFIED' | 'PENDING'} verificationStatus
 * @property {string} linkedAt
 */

/**
 * @typedef {object} ParentProfileDto
 * @property {string} id
 * @property {string} userId
 * @property {string} fullName
 * @property {string} phoneNormalized
 * @property {string | null} email
 * @property {'Father' | 'Mother' | 'Guardian'} relationshipType
 * @property {number} [linkedChildrenCount]
 * @property {string} createdAt
 * @property {ParentChildLinkDto[]} [children]
 */

/**
 * @typedef {object} VerifiedChildSummaryDto
 * @property {string} linkId
 * @property {string} studentId
 * @property {string} admissionNumber
 * @property {string} fullName
 * @property {string} dateOfBirth
 * @property {string} gender
 * @property {string | null} photoFileId
 * @property {string} lifecycleStatus
 * @property {string | null} classId
 * @property {boolean} isPrimary
 * @property {'VERIFIED'} verificationStatus
 */

/**
 * Project a parent list item or base profile into its API DTO.
 *
 * @param {Record<string, any> | null} parent
 * @returns {ParentProfileDto | null}
 */
export function toParentProfileDto(parent) {
  if (!parent) return null;
  return {
    id: parent.id,
    userId: parent.userId,
    fullName: parent.fullName,
    phoneNormalized: parent.phoneNormalized,
    email: parent.email ?? null,
    relationshipType: parent.relationshipType,
    ...(parent.linkedChildrenCount !== undefined
      ? { linkedChildrenCount: Number(parent.linkedChildrenCount ?? 0) }
      : {}),
    createdAt: parent.createdAt,
  };
}

/**
 * Project a parent detail record with role-scoped child-link filtering:
 * - Admin (`isAdmin: true`): returns all linked children (including `PENDING`).
 * - Parent (`isAdmin: false`): returns strictly `VERIFIED` child links.
 *
 * @param {Record<string, any> | null} parent
 * @param {{ isAdmin?: boolean }} [options]
 * @returns {ParentProfileDto | null}
 */
export function toParentDetailDto(parent, options = {}) {
  if (!parent) return null;
  const isAdmin = Boolean(options.isAdmin);
  const children = Array.isArray(parent.children) ? parent.children : [];
  const scopedChildren = isAdmin
    ? children
    : children.filter((child) => child.verificationStatus === 'VERIFIED');

  return {
    ...toParentProfileDto(parent),
    children: scopedChildren.map((c) => ({
      linkId: c.linkId,
      studentId: c.studentId,
      admissionNumber: c.admissionNumber,
      fullName: c.fullName,
      lifecycleStatus: c.lifecycleStatus,
      photoFileId: c.photoFileId ?? null,
      isPrimary: Boolean(c.isPrimary),
      verificationStatus: c.verificationStatus,
      linkedAt: c.linkedAt,
    })),
  };
}

/**
 * Project a verified child summary entry for `/api/v1/parents/my-children`.
 *
 * @param {Record<string, any> | null} child
 * @returns {VerifiedChildSummaryDto | null}
 */
export function toVerifiedChildDto(child) {
  if (!child) return null;
  return {
    linkId: child.linkId,
    studentId: child.studentId,
    admissionNumber: child.admissionNumber,
    fullName: child.fullName,
    dateOfBirth: child.dateOfBirth,
    gender: child.gender,
    photoFileId: child.photoFileId ?? null,
    lifecycleStatus: child.lifecycleStatus,
    classId: child.classId ?? null,
    isPrimary: Boolean(child.isPrimary),
    verificationStatus: child.verificationStatus,
  };
}
