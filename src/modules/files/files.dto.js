/**
 * Role-scoped Data Transfer Objects (DTOs) for the Files (`R2`) module.
 */

/**
 * Public file metadata returned to callers (strips internal `r2ObjectKey`).
 *
 * @typedef {object} PublicFileDto
 * @property {string} id
 * @property {string} category
 * @property {string} mimeType
 * @property {number} sizeBytes
 * @property {string | null} ownerEntityType
 * @property {string | null} ownerEntityId
 * @property {string | null} uploadedByUserId
 * @property {string} createdAt
 */

/**
 * Project a file object record to a safe public DTO without exposing `r2ObjectKey`.
 *
 * @param {{
 *   id: string,
 *   category: string,
 *   mimeType: string,
 *   sizeBytes: number,
 *   ownerEntityType?: string | null,
 *   ownerEntityId?: string | null,
 *   uploadedByUserId?: string | null,
 *   createdAt: string,
 * }} fileRecord
 * @returns {PublicFileDto}
 */
export function toPublicFileDto(fileRecord) {
  return {
    id: fileRecord.id,
    category: fileRecord.category,
    mimeType: fileRecord.mimeType,
    sizeBytes: fileRecord.sizeBytes,
    ownerEntityType: fileRecord.ownerEntityType ?? null,
    ownerEntityId: fileRecord.ownerEntityId ?? null,
    uploadedByUserId: fileRecord.uploadedByUserId ?? null,
    createdAt: fileRecord.createdAt,
  };
}
